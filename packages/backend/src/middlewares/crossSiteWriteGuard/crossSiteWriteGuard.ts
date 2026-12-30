import { ForbiddenError } from '@lightdash/common';
import type { Request, RequestHandler } from 'express';
import Logger from '../../logging/logger';
import { sanitizeRequestUrl } from '../../logging/sanitizeRequestUrl';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const originOf = (url: string): string | undefined => {
    try {
        // A URL with no usable scheme serialises to "null", which is also
        // what a sandboxed frame sends as its Origin. Never let those match.
        const { origin } = new URL(url);
        return origin === 'null' ? undefined : origin;
    } catch {
        return undefined;
    }
};

export type AppOrigins = {
    /** The public address of the app (`SITE_URL`). */
    siteUrl: string;
    /** The address the headless browser loads the app from. */
    internalLightdashHost: string;
};

/**
 * Whether a browser sent this request from an origin other than the app's.
 *
 * `Sec-Fetch-Site` is the browser's own answer and a page cannot set it, so it
 * wins when present. Browsers leave it off plain-HTTP hosts, so fall back to
 * `Origin`, which they put on every cross-origin write. It must equal, scheme
 * and port included, one of:
 *
 * - the site URL
 * - the address the headless browser loads the app from
 * - the `Host` this request was sent to, on the site URL's scheme. This keeps
 *   an instance working when its site URL names the wrong host. The scheme is
 *   the configured one, never the connection's: behind a proxy that ends TLS
 *   the connection is always HTTP, and an HTTP origin must not pass for an
 *   HTTPS instance.
 *
 * A request with neither header did not come from a page on another site
 * (the CLI, scripts, webhooks) and cannot carry someone else's cookie.
 */
export const isCrossSiteRequest = (
    req: Request,
    { siteUrl, internalLightdashHost }: AppOrigins,
): boolean => {
    const fetchSite = req.get('sec-fetch-site');
    if (fetchSite !== undefined) {
        return fetchSite !== 'same-origin' && fetchSite !== 'none';
    }
    const origin = req.get('origin');
    if (origin === undefined) {
        return false;
    }
    const siteOrigin = originOf(siteUrl);
    const appOrigins = [
        siteOrigin,
        originOf(internalLightdashHost),
        siteOrigin &&
            originOf(`${new URL(siteOrigin).protocol}//${req.get('host')}`),
    ];
    return !appOrigins.includes(origin);
};

/**
 * Refuses a write that carries a signed-in session and came from another
 * site. CORS never lets another origin use the session cookie, but a form
 * post skips the CORS preflight; this closes that gap for every route.
 *
 * Mount it after the session is loaded. Requests with no session pass, so
 * clients on other origins that use a token or an embed JWT are not affected.
 */
export const createCrossSiteWriteGuard =
    (appOrigins: AppOrigins): RequestHandler =>
    (req, res, next) => {
        if (
            !WRITE_METHODS.has(req.method) ||
            !req.isAuthenticated?.() ||
            !isCrossSiteRequest(req, appOrigins)
        ) {
            next();
            return;
        }
        Logger.warn('Refused a cross-site write on a signed-in session', {
            method: req.method,
            path: sanitizeRequestUrl(req.path),
            origin: req.get('origin'),
            fetchSite: req.get('sec-fetch-site'),
        });
        next(new ForbiddenError('Action not available from another site'));
    };
