import { JWT_HEADER_NAME, TooManyRequestsError } from '@lightdash/common';
import { type Request, type RequestHandler } from 'express';
import { type Knex } from 'knex';
import { createHash } from 'node:crypto';
import { getRouteTemplate } from '../../auth/operationAccess/routeOperation';
import Logger from '../../logging/logger';
import { getClientAddress } from '../../utils/clientAddress';
import {
    isCrossSiteRequest,
    type AppOrigins,
} from '../crossSiteWriteGuard/crossSiteWriteGuard';
import {
    creditsFor,
    extendedBanEnd,
    factorsToCheck,
    factorToDebit,
    GREYLIST_MINUTES,
    greylistedUntil,
    WINDOW_MINUTES,
    type Arrival,
    type Entry,
    type Factor,
    type Outcome,
} from './creditGreylistRules';

const TABLE = 'greylist_credits';
const REFRESH_MS = 5000;
const MAX_KNOWN_TOKENS = 50_000;

type Row = { kind: string; key: string; credits: number; expires_at: Date };
type Cache = Map<string, Map<string, Entry>>;

const hash = (value: string): string =>
    createHash('sha256').update(value).digest('hex');

// Names the route without the URL's values, which can be invite codes or
// tokens. A sub-router's pattern has no prefix, so the API area is added.
const describeFailure = (req: Request, { statusCode, method }: Outcome) => {
    const area = /^\/api\/v\d+\/[\w-]+/.exec(req.originalUrl)?.[0] ?? 'other';
    const route = getRouteTemplate('', req.route) ?? 'none';
    return `${statusCode} ${method} ${area} (route ${route})`;
};

// OAuth also accepts a token in the URL. Keyed as if it came in the header, so
// moving a token there does not give it a fresh start.
const getPresentedToken = (req: Request): string | undefined => {
    const { access_token: urlToken } = req.query;
    return (
        req.get('authorization') ??
        req.get(JWT_HEADER_NAME) ??
        (urlToken ? `Bearer ${urlToken}` : undefined)
    );
};

const isSignedIn = (req: Request): boolean =>
    Boolean(req.user) || req.account?.isAuthenticated() === true;

const withEntry = (cache: Cache, row: Row): Cache => {
    const entries = cache.get(row.kind) ?? new Map<string, Entry>();
    entries.set(row.key, {
        credits: row.credits,
        expiresAt: row.expires_at.getTime(),
    });
    return cache.set(row.kind, entries);
};

export const createCreditGreylistMiddleware = ({
    database,
    trustProxy,
    trustProxyHops,
    appOrigins,
    mode,
}: {
    database: Knex;
    trustProxy: boolean;
    trustProxyHops: number | undefined;
    appOrigins: AppOrigins;
    /** `log` scores and records bans without refusing anything. */
    mode: 'log' | 'block';
}): RequestHandler => {
    // The whole table, reloaded every few seconds: requests never query it.
    let cache: Cache = new Map();
    // Tokens are checked inside the routes, after the entry check, so each
    // pod learns a token is good, and whose it is, the first time it
    // authenticates. An embed viewer has no user.
    const provenTokens = new Map<string, string | null>();

    const refresh = async () => {
        await database(TABLE)
            .where('expires_at', '<=', database.fn.now())
            .delete();
        const rows: Row[] = await database(TABLE).select(
            'kind',
            'key',
            'credits',
            'expires_at',
        );
        cache = rows.reduce(withEntry, new Map());
    };

    // Keep in step with debitEntry in the rules.
    const debit = async (
        { kind, key }: Factor,
        cap: number,
        describe: () => string,
    ) => {
        const { rows } = await database.raw<{ rows: Row[] }>(
            `
            INSERT INTO ${TABLE} AS t (kind, key, credits, expires_at)
            VALUES (:kind, :key, :cap - 1, now() + interval '${WINDOW_MINUTES} minutes')
            ON CONFLICT (kind, key) DO UPDATE SET
                credits = CASE
                    WHEN t.expires_at <= now() THEN :cap - 1
                    ELSE t.credits - 1
                END,
                expires_at = CASE
                    WHEN t.expires_at <= now() THEN now() + interval '${WINDOW_MINUTES} minutes'
                    WHEN t.credits <= 1 THEN now() + interval '${GREYLIST_MINUTES} minutes'
                    ELSE t.expires_at
                END
            WHERE t.credits > 0 OR t.expires_at <= now()
            RETURNING kind, key, credits, expires_at
            `,
            { kind, key, cap },
        );
        if (rows.length === 0) return;
        withEntry(cache, rows[0]);
        if (rows[0].credits <= 0) {
            Logger.warn(
                `${mode === 'block' ? 'Greylisted' : 'Would greylist'} ${kind} ${key} for ${GREYLIST_MINUTES} minutes: out of credit, last failure ${describe()}`,
            );
        }
    };

    const extendBan = async ({ kind, key }: Factor) => {
        await database(TABLE)
            .where({ kind, key })
            .where('credits', '<=', 0)
            .update({
                expires_at: database.raw(
                    `now() + interval '${GREYLIST_MINUTES} minutes'`,
                ),
            });
    };

    const logFailure = (action: string) => (error: unknown) =>
        Logger.error(`Credit greylist ${action} failed: ${error}`);

    refresh().catch(logFailure('refresh'));
    setInterval(
        () => refresh().catch(logFailure('refresh')),
        REFRESH_MS,
    ).unref();

    return (req, res, next) => {
        const presented = getPresentedToken(req);
        const tokenHash = presented ? hash(presented) : undefined;
        const arrival: Arrival = {
            ip: getClientAddress(req, trustProxy, trustProxyHops),
            sessionUserUuid: req.user?.userUuid,
            tokenHash,
            tokenUserUuid: tokenHash ? provenTokens.get(tokenHash) : undefined,
        };

        const now = Date.now();
        const banned = factorsToCheck(arrival)
            .map((factor) => ({
                factor,
                entry: cache.get(factor.kind)?.get(factor.key),
            }))
            .find(({ entry }) => greylistedUntil(entry, now) !== undefined);
        if (banned?.entry) {
            const { factor, entry } = banned;
            const extendedEnd = extendedBanEnd(arrival, req.method, entry, now);
            if (extendedEnd !== undefined) {
                // Updated here first so this pod does not write again for
                // every request that follows.
                entry.expiresAt = extendedEnd;
                extendBan(factor).catch(logFailure('ban extension'));
            }
            if (mode === 'block') {
                const secondsLeft = Math.ceil((entry.expiresAt - now) / 1000);
                res.set('Retry-After', String(secondsLeft));
                next(
                    new TooManyRequestsError(
                        `Too many failed requests. Try again in ${Math.ceil(secondsLeft / 60)} minutes.`,
                    ),
                );
                return;
            }
        }

        res.on('finish', () => {
            const signedIn = isSignedIn(req);
            const userUuid = signedIn ? req.user?.userUuid : undefined;

            if (tokenHash && signedIn && !arrival.sessionUserUuid) {
                if (provenTokens.size >= MAX_KNOWN_TOKENS) provenTokens.clear();
                provenTokens.set(tokenHash, userUuid ?? null);
            }

            const outcome: Outcome = {
                statusCode: res.statusCode,
                method: req.method,
                routeMatched: req.route !== undefined,
                signedIn,
                userUuid,
                userCreatedAt: signedIn ? req.user?.createdAt : undefined,
                crossSite: isCrossSiteRequest(req, appOrigins),
            };
            const factor = factorToDebit(arrival, outcome);
            if (!factor) return;
            const finishedAt = Date.now();
            const entry = cache.get(factor.kind)?.get(factor.key);
            // Already greylisted: the write would change nothing.
            if (greylistedUntil(entry, finishedAt) !== undefined) return;
            debit(factor, creditsFor(factor, outcome, finishedAt), () =>
                describeFailure(req, outcome),
            ).catch(logFailure('debit'));
        });

        next();
    };
};
