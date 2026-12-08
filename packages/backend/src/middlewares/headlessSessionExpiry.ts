import type { NextFunction, Request, Response } from 'express';

/**
 * Headless browser sessions have a fixed lifetime. `rolling` would slide it on
 * every request, so pin the expiry back and drop the session once it passes.
 * Must run after express-session and before passport.session().
 */
export const headlessSessionExpiryMiddleware = (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    const expiresAt = req.session?.headlessExpiresAt;
    if (expiresAt === undefined) {
        next();
        return;
    }
    if (Date.now() >= expiresAt) {
        // Destroys the stored session; the request continues signed out
        req.session.regenerate((err) => next(err));
        return;
    }
    req.session.cookie.expires = new Date(expiresAt);
    next();
};
