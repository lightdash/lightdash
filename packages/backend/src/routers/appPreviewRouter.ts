import { GetObjectCommand, S3ServiceException } from '@aws-sdk/client-s3';
import {
    LIGHTDASH_APP_PREVIEW_TOKEN_MAX_AGE_SECONDS,
    type DataAppViewOutcome,
} from '@lightdash/common';
import express, { type Router } from 'express';
import { type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'path';
import { validate as isValidUuid } from 'uuid';
import { createS3ClientFromConfig } from '../clients/Aws/S3BaseClient';
import {
    type AppRuntimeConfig,
    type LightdashSecrets,
} from '../config/parseConfig';
import {
    appVersionAssetKey,
    appVersionIndexHtmlKey,
} from '../ee/services/AppGenerateService/appBundleStorage';
import Logger from '../logging/logger';
import {
    verifyPreviewToken,
    type PreviewTokenPayload,
} from './appPreviewToken';

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
    '.js': 'application/javascript',
    '.mjs': 'application/javascript',
    '.css': 'text/css',
    '.html': 'text/html',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.eot': 'application/vnd.ms-fontobject',
    '.map': 'application/json',
};

export const buildCspHeader = (
    config: AppRuntimeConfig,
    frameAncestors: string[],
    browserImageOrigins: string[] = [],
): string => {
    const { cdnOrigin, cspAllowedOrigins, previewOrigin, lightdashOrigin } =
        config;

    // The preview iframe is sandboxed without `allow-same-origin`, so its
    // document origin is opaque. WebKit/Safari resolves the CSP `'self'`
    // keyword against that opaque origin — which matches nothing — and blocks
    // the app's own scripts, styles, and fetches. Chromium/Firefox resolve
    // `'self'` against the response URL's origin, so they load fine. Listing
    // the serving origin explicitly alongside `'self'` makes the policy work
    // in all three. The iframe is served from `previewOrigin` in production
    // (cross-origin previews) and same-origin (`lightdashOrigin`) in dev.
    const selfOrigin = previewOrigin || lightdashOrigin;

    // Compose a source list, dropping the null cdnOrigin / empty entries.
    const sources = (...parts: (string | false | null)[]): string =>
        ["'self'", selfOrigin, ...parts, cdnOrigin]
            .filter((s): s is string => Boolean(s))
            .join(' ');

    const directives: string[] = [
        `default-src 'none'`,
        // blob: in script-src is required for blob workers to EXECUTE — the
        // inherited CSP checks the worker's own script against script-src,
        // while worker-src below only gates its creation.
        `script-src ${sources('blob:')}`,
        `style-src ${sources("'unsafe-inline'", ...cspAllowedOrigins)}`,
        // Allow same-origin fetch so html-to-image can inline @font-face
        // sources and <img>/background URLs when capturing screenshots.
        // The iframe is sandboxed (`allow-scripts allow-modals`) with an
        // opaque origin, so any fetch it makes is uncredentialed and can't
        // exfiltrate user data — the postMessage bridge remains the only
        // path to the authenticated Lightdash API.
        `connect-src ${sources()}`,
        // Many libraries (canvas-confetti, deck.gl, comlink) run animation or
        // compute in workers created from blob: URLs. Blob workers execute the
        // app's own already-running code and inherit this CSP, so allowing
        // them adds no new network or exfiltration path. child-src is the
        // worker fallback on older Safari.
        `worker-src ${sources('blob:')}`,
        `child-src ${sources('blob:')}`,
        `img-src ${sources('data:', ...browserImageOrigins)}`,
        `font-src ${sources(...cspAllowedOrigins)}`,
        `frame-ancestors ${frameAncestors.join(' ')}`,
        `object-src 'none'`,
        // Constrain <base> to the serving origin instead of blocking it
        // outright — html-to-image serializes the cloned DOM into an SVG
        // <foreignObject> whose rendering can trip a base-uri check, and a
        // `'none'` policy there aborts the whole screenshot. `'self'` alone
        // fails under Safari's opaque sandbox origin (see above), so the
        // explicit origin is listed here too.
        `base-uri ${sources()}`,
        // The iframe sandbox grants allow-forms so submit events reach app
        // handlers; this keeps a native (un-prevented) submission from
        // navigating anywhere, so forms cannot exfiltrate to external URLs.
        `form-action 'none'`,
    ];

    return directives.join('; ');
};

/**
 * A JWT embed is framed by the customer's site, so it keeps the embed
 * allowlist. Everything else is framed by this instance and can be narrowed.
 */
export const resolveFrameAncestors = (
    config: Pick<AppRuntimeConfig, 'frameAncestors'>,
    embedFrameAncestors: string[],
    viewContext: PreviewTokenPayload['viewContext'],
): string[] =>
    viewContext !== 'embed' && config.frameAncestors.length > 0
        ? ["'self'", ...config.frameAncestors]
        : embedFrameAncestors;

/**
 * Validates that a filename is safe for use in an S3 key.
 * Only allows alphanumeric characters, hyphens, underscores, and dots.
 * Rejects path traversal attempts (e.g. "../", "..\\").
 */
const isSafeFilename = (filename: string): boolean =>
    /^[a-zA-Z0-9._-]+$/.test(filename) && !filename.includes('..');

/**
 * Validates that a token is in a plausible JWT shape (3 base64url
 * segments). Tighter validation runs in `verifyPreviewToken`; this guard
 * just keeps stray bytes from being included in S3 keys / logs.
 */
const isPlausibleToken = (token: string): boolean =>
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);

export const createAppPreviewRouter = (
    config: AppRuntimeConfig,
    lightdashSecrets: LightdashSecrets,
    /**
     * Same frame-ancestor allowlist as `/embed/*`. Embed-minted preview
     * tokens always get it; other tokens get `config.frameAncestors` when set.
     */
    embedFrameAncestors: string[],
    onPreviewView?: (
        payload: PreviewTokenPayload,
        navigationId: string | null,
    ) => void,
    onPreviewOutcome?: (
        payload: PreviewTokenPayload,
        navigationId: string | null,
        outcome: Extract<DataAppViewOutcome, 'html_loaded' | 'html_error'>,
    ) => void,
): Router => {
    const router = express.Router({ strict: true });

    // Host header validation — defense-in-depth for domain isolation.
    // When APP_RUNTIME_PREVIEW_ORIGIN is set (production), reject requests
    // that arrive on the wrong hostname (e.g. the main app domain).
    // previewOrigin is a full URL (e.g. "https://preview.lightdash.cloud")
    // consistent with other *_ORIGIN env vars, so we extract the hostname.
    if (config.previewOrigin) {
        const previewHostname = new URL(config.previewOrigin).hostname;
        router.use((req, res, next) => {
            if (req.hostname !== previewHostname) {
                res.status(404).json({
                    status: 'error',
                    error: { message: 'Not found' },
                });
                return;
            }
            next();
        });
    }

    const s3 = config.s3 !== null ? createS3ClientFromConfig(config.s3) : null;

    const frameAncestorsFor = (payload: PreviewTokenPayload): string[] =>
        resolveFrameAncestors(config, embedFrameAncestors, payload.viewContext);

    const setSecurityHeaders = (
        res: express.Response,
        payload: PreviewTokenPayload,
    ): void => {
        res.setHeader(
            'Content-Security-Policy',
            buildCspHeader(
                config,
                frameAncestorsFor(payload),
                payload.browserImageOrigins,
            ),
        );
        res.removeHeader('X-Frame-Options');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    };

    const fetchFromS3 = async (
        s3Key: string,
        abortSignal: AbortSignal,
    ): Promise<
        | { ok: true; body: Readable }
        | { ok: false; status: number; message: string }
    > => {
        if (!s3 || !config.s3) {
            return {
                ok: false,
                status: 503,
                message: 'App runtime storage not configured',
            };
        }

        try {
            const response = await s3.send(
                new GetObjectCommand({
                    Bucket: config.s3.bucket,
                    Key: s3Key,
                }),
                { abortSignal },
            );

            if (!response.Body) {
                return {
                    ok: false,
                    status: 404,
                    message: 'Not found',
                };
            }

            return { ok: true, body: response.Body as Readable };
        } catch (error) {
            if (abortSignal.aborted) throw error;
            if (
                error instanceof S3ServiceException &&
                (error.$metadata?.httpStatusCode === 404 ||
                    error.name === 'NoSuchKey')
            ) {
                return { ok: false, status: 404, message: 'Not found' };
            }

            Logger.error(
                `Failed to fetch from S3: ${error instanceof Error ? error.message : String(error)}`,
            );
            return {
                ok: false,
                status: 502,
                message: 'Failed to fetch app bundle',
            };
        }
    };

    const streamFromS3 = async (
        s3Key: string,
        res: express.Response,
        prepareResponse: () => void,
    ): Promise<boolean> => {
        const controller = new AbortController();
        const cancel = () => {
            if (!res.writableFinished) controller.abort();
        };
        res.once('close', cancel);

        try {
            const result = await fetchFromS3(s3Key, controller.signal);
            if (!result.ok) {
                if (!res.destroyed) {
                    res.status(result.status).json({
                        status: 'error',
                        error: { message: result.message },
                    });
                }
                return false;
            }
            if (res.destroyed) {
                controller.abort();
                result.body.destroy();
                return false;
            }

            prepareResponse();
            await pipeline(result.body, res, {
                signal: controller.signal,
            });
            return true;
        } catch (error) {
            if (!controller.signal.aborted) {
                Logger.error(
                    `Failed to stream app bundle: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
            // SDK checksum wrappers don't destroy their underlying HTTP stream.
            controller.abort();
            res.destroy();
            return false;
        } finally {
            res.removeListener('close', cancel);
        }
    };

    // -- Auth middleware ------------------------------------------------

    /**
     * Verifies a JWT from the `:token` path segment.
     *
     * The token lives in the URL path (not a query param) so that Vite's
     * relative asset URLs (`./assets/foo.js`) naturally inherit the
     * token when the browser resolves them against the iframe's URL.
     * That way runtime-rendered <img> / dynamic chunks / lazy modules all
     * authenticate without any client-side URL rewriting.
     */
    const requireToken: express.RequestHandler = (req, res, next) => {
        const { appUuid, version, token } = req.params;

        if (!isValidUuid(appUuid)) {
            res.status(400).json({
                status: 'error',
                error: { message: 'Invalid UUID format' },
            });
            return;
        }

        // Canonical form only: "0002" and "2.0" both parse to 2, so the URL
        // would disagree with the version the token authorises.
        const versionNum = Number(version);
        if (
            !Number.isInteger(versionNum) ||
            versionNum < 1 ||
            String(versionNum) !== version
        ) {
            res.status(400).json({
                status: 'error',
                error: { message: 'Version must be a positive integer' },
            });
            return;
        }

        if (typeof token !== 'string' || !isPlausibleToken(token)) {
            res.status(401).json({
                status: 'error',
                error: { message: 'Invalid token' },
            });
            return;
        }

        const result = verifyPreviewToken(
            token,
            lightdashSecrets,
            appUuid,
            versionNum,
        );

        if (!result.ok) {
            res.status(result.status).json({
                status: 'error',
                error: { message: result.message },
            });
            return;
        }

        res.locals.previewTokenPayload = result.payload;
        next();
    };

    // -- Routes ---------------------------------------------------------

    // Redirect to trailing slash so relative asset paths resolve correctly.
    // Without it, "./assets/foo.css" from "/api/apps/X/versions/Y/t/Z" would
    // resolve to "/api/apps/X/versions/Y/t/assets/foo.css" (wrong); the
    // trailing slash makes it resolve to ".../t/Z/assets/foo.css".
    router.get('/:appUuid/versions/:version/t/:token', (req, res) => {
        const queryString = req.originalUrl.includes('?')
            ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
            : '';
        res.redirect(302, `${req.baseUrl}${req.path}/${queryString}`);
    });

    // Serve index.html for an app version.
    //
    // The token-in-path scheme means every relative asset URL emitted by
    // Vite (`./assets/foo.js`) inherits the token segment when the browser
    // resolves it against this URL — no bundle rewriting or client-side
    // patching is needed for runtime-rendered assets (theme images,
    // dynamic imports, lazy chunks) to authenticate.
    router.get(
        '/:appUuid/versions/:version/t/:token/',
        requireToken,
        async (req, res) => {
            const previewTokenPayload = res.locals
                .previewTokenPayload as PreviewTokenPayload;
            // Key off the token's version, not the URL's: it is the one the
            // middleware validated and the token authorises.
            const s3Key = appVersionIndexHtmlKey(
                previewTokenPayload.appUuid,
                previewTokenPayload.version,
            );
            const navigationId =
                typeof req.query.navigationId === 'string' &&
                isValidUuid(req.query.navigationId)
                    ? req.query.navigationId
                    : null;
            const completed = await streamFromS3(s3Key, res, () => {
                setSecurityHeaders(res, previewTokenPayload);
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.setHeader('Cache-Control', 'no-store');
                // The MCP chart view fetches the document itself instead of framing this URL.
                if (previewTokenPayload.viewContext === 'mcp') {
                    res.setHeader('Access-Control-Allow-Origin', '*');
                }
                try {
                    onPreviewView?.(previewTokenPayload, navigationId);
                } catch {
                    Logger.warn('Failed to record app HTML load');
                }
            });
            try {
                onPreviewOutcome?.(
                    previewTokenPayload,
                    navigationId,
                    completed ? 'html_loaded' : 'html_error',
                );
            } catch {
                Logger.warn('Failed to record app HTML outcome');
            }
        },
    );

    // CORS for asset fetches from the sandboxed iframe.
    //
    // The iframe is loaded with `sandbox="allow-scripts allow-modals"` (no
    // `allow-same-origin`), so its document origin is the opaque value
    // `null` — regardless of whether the iframe URL is same-origin as the
    // parent. Vite emits `<script type="module" crossorigin>` and
    // `<link rel="stylesheet" crossorigin>` tags, which become CORS
    // requests from that opaque origin and get preflighted. Without these
    // headers the browser blocks the subsequent GET and the iframe
    // renders as a blank page.
    //
    // Mounted as `router.use` so it runs before the GET handler and
    // short-circuits OPTIONS preflights.
    router.use(
        '/:appUuid/versions/:version/t/:token/assets/:filename',
        (req, res, next) => {
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            if (req.method === 'OPTIONS') {
                // GET is the only method these routes accept, but the
                // headless browser adds a custom `Lightdash-Headless-
                // Browser-Context` header that propagates to subresource
                // fetches from inside the sandboxed iframe. The preflight
                // surfaces that in `Access-Control-Request-Headers`, so
                // the response needs a permissive `Allow-Headers`.
                res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
                res.setHeader('Access-Control-Allow-Headers', '*');
                res.setHeader('Access-Control-Max-Age', '86400');
                res.status(204).end();
                return;
            }
            next();
        },
    );

    // Serve static assets (JS, CSS, fonts, images). The token segment in
    // the path authenticates the request.
    router.get(
        '/:appUuid/versions/:version/t/:token/assets/:filename',
        requireToken,
        async (req, res) => {
            const { filename } = req.params;

            if (!isSafeFilename(filename)) {
                res.status(400).json({
                    status: 'error',
                    error: { message: 'Invalid filename' },
                });
                return;
            }

            const previewTokenPayload = res.locals
                .previewTokenPayload as PreviewTokenPayload;
            const s3Key = appVersionAssetKey(
                previewTokenPayload.appUuid,
                previewTokenPayload.version,
                filename,
            );
            const ext = path.extname(filename).toLowerCase();
            const contentType =
                CONTENT_TYPE_BY_EXT[ext] || 'application/octet-stream';

            await streamFromS3(s3Key, res, () => {
                // Allow cross-origin loading from sandboxed iframes (opaque origin).
                res.setHeader('Access-Control-Allow-Origin', '*');
                res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
                res.setHeader('Content-Type', contentType);
                res.setHeader('X-Content-Type-Options', 'nosniff');
                // Replaces the main app's policy that helmet set earlier. The
                // `sandbox` directive only takes effect when an asset is
                // opened as a document (an SVG or HTML file navigated to
                // directly): it then gets an opaque origin and runs no
                // script. Loading the asset as a script, style, font or
                // image is unaffected.
                res.setHeader(
                    'Content-Security-Policy',
                    `${buildCspHeader(
                        config,
                        frameAncestorsFor(previewTokenPayload),
                        previewTokenPayload.browserImageOrigins,
                    )}; sandbox`,
                );
                // `private` keeps shared caches (the CDN) from storing the
                // response: a shared cache would keep serving it after the
                // token in the URL expires, and on any host that shares its
                // cache key. The URL changes with every token, so only the
                // browser that holds the token can reuse the entry, and
                // caching it past the token's lifetime gains nothing.
                res.setHeader(
                    'Cache-Control',
                    `private, max-age=${LIGHTDASH_APP_PREVIEW_TOKEN_MAX_AGE_SECONDS}, immutable`,
                );
            });
        },
    );

    return router;
};
