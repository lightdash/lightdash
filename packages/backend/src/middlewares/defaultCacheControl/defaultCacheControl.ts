import { type RequestHandler } from 'express';

/**
 * Every response is `private` unless a later handler says otherwise, so a
 * shared cache (a CDN in front of the backend) stores a response only when
 * its route opts in with `public`. Without a default, a CDN that caches by
 * content type stores any image, PDF, script or stylesheet a route sends
 * without a Cache-Control header, and serves it to requests the route would
 * have refused.
 *
 * `private` alone leaves browser caching as it is with no header at all.
 */
export const setDefaultCacheControl: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'private');
    next();
};
