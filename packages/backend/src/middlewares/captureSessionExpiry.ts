import { AuthorizationError } from '@lightdash/common';
import type { NextFunction, Request, Response } from 'express';

// `rolling` touches every response to now + maxAge; hold a capture session at its deadline
export const pinCaptureSessionExpiry = (session: Request['session']) => {
    const expiresAt = session.captureExpiresAt;
    if (expiresAt === undefined) return;
    Object.defineProperty(session, 'touch', {
        configurable: true,
        value: () => {
            // eslint-disable-next-line no-param-reassign
            session.cookie.expires = new Date(expiresAt);
            return session;
        },
    });
};

/**
 * Capture sessions have a fixed lifetime that requests never extend.
 * Must run after express-session and before passport.session().
 */
export const captureSessionExpiryMiddleware = (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    const expiresAt = req.session?.captureExpiresAt;
    if (expiresAt === undefined) {
        next();
        return;
    }
    if (Date.now() >= expiresAt) {
        req.session.destroy((err) =>
            next(err ?? new AuthorizationError('This session has expired')),
        );
        return;
    }
    pinCaptureSessionExpiry(req.session);
    next();
};
