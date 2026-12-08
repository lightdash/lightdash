import { AuthorizationError } from '@lightdash/common';
import type { NextFunction, Request, Response } from 'express';
import { headlessSessionExpiryMiddleware } from './headlessSessionExpiry';

const run = (session: Record<string, unknown>) => {
    const next = vi.fn() as unknown as NextFunction;
    headlessSessionExpiryMiddleware(
        { session } as unknown as Request,
        {} as Response,
        next,
    );
    return next;
};

describe('headlessSessionExpiryMiddleware', () => {
    it('leaves ordinary sessions alone', () => {
        const touch = vi.fn();
        const session = { cookie: {}, touch };
        const next = run(session);
        expect(next).toHaveBeenCalledWith();
        expect(session.touch).toBe(touch);
    });

    it('destroys an expired headless session and refuses the request', () => {
        const destroy = vi.fn((cb: (err?: unknown) => void) => cb());
        const next = run({
            headlessExpiresAt: Date.now() - 1,
            cookie: {},
            destroy,
        });
        expect(destroy).toHaveBeenCalledOnce();
        expect(next).toHaveBeenCalledWith(expect.any(AuthorizationError));
    });
});
