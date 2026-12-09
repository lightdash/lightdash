import { AuthorizationError } from '@lightdash/common';
import type { NextFunction, Request, Response } from 'express';
import { captureSessionExpiryMiddleware } from './captureSessionExpiry';

const run = (session: Record<string, unknown>) => {
    const next = vi.fn() as unknown as NextFunction;
    captureSessionExpiryMiddleware(
        { session } as unknown as Request,
        {} as Response,
        next,
    );
    return next;
};

describe('captureSessionExpiryMiddleware', () => {
    it('destroys an expired capture session and refuses the request', () => {
        const destroy = vi.fn((cb: (err?: unknown) => void) => cb());
        const next = run({
            captureExpiresAt: Date.now() - 1,
            cookie: {},
            destroy,
        });
        expect(destroy).toHaveBeenCalledOnce();
        expect(next).toHaveBeenCalledWith(expect.any(AuthorizationError));
    });
});
