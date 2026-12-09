import {
    AuthorizationError,
    LightdashRequestMethodHeader,
} from '@lightdash/common';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { Request, RequestHandler } from 'express';
import { lightdashConfig } from '../config/lightdashConfig';
import Logger from '../logging/logger';

export const HeadlessRenderKeyHeader = 'Lightdash-Headless-Browser-Key';

// Fixed, never renewed. Covers the longest render: every screenshot retry on one login.
export const HEADLESS_RENDER_SESSION_TTL_MS = Math.max(
    30 * 60 * 1000,
    (lightdashConfig.headlessBrowser.maxScreenshotRetries + 1) *
        2 *
        lightdashConfig.headlessBrowser.screenshotTimeoutMs,
);

const hashKey = (key: string) => createHash('sha256').update(key).digest();

/**
 * Binds the session to a key that only the render's request interception
 * knows, so the cookie alone is useless outside the render.
 */
export const markHeadlessRenderSession = (req: Request): string => {
    const renderKey = randomBytes(32).toString('base64url');
    req.session.headlessRender = {
        keyHash: hashKey(renderKey).toString('hex'),
        expiresAt: Date.now() + HEADLESS_RENDER_SESSION_TTL_MS,
    };
    req.session.cookie.maxAge = HEADLESS_RENDER_SESSION_TTL_MS;
    return renderKey;
};

type RefusalReason = 'expired' | 'missing_key' | 'wrong_key';

// The signature of a render cookie replayed outside its render
const logRefusedRenderSession = (req: Request, reason: RefusalReason) => {
    Logger.warn(`Headless render session refused: ${reason}`, {
        reason,
        userUuid: req.user?.userUuid,
        organizationUuid: req.user?.organizationUuid,
        method: req.method,
        path: req.path,
        ip: req.ip,
        userAgent: req.get('user-agent'),
        requestMethod: req.get(LightdashRequestMethodHeader),
        sessionExpiresAt: new Date(
            req.session.headlessRender?.expiresAt ?? 0,
        ).toISOString(),
    });
};

export const headlessRenderSessionMiddleware: RequestHandler = (
    req,
    res,
    next,
) => {
    const mark = req.session?.headlessRender;
    if (!mark) {
        next();
        return;
    }
    if (Date.now() >= mark.expiresAt) {
        logRefusedRenderSession(req, 'expired');
        req.session.destroy(() => next(new AuthorizationError()));
        return;
    }
    const key = req.header(HeadlessRenderKeyHeader);
    if (
        key === undefined ||
        !timingSafeEqual(hashKey(key), Buffer.from(mark.keyHash, 'hex'))
    ) {
        logRefusedRenderSession(
            req,
            key === undefined ? 'missing_key' : 'wrong_key',
        );
        next(new AuthorizationError());
        return;
    }
    next();
};
