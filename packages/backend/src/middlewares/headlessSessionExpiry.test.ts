import type { NextFunction, Request, Response } from 'express';
import { headlessSessionExpiryMiddleware } from './headlessSessionExpiry';

const run = (session: Record<string, unknown> | undefined) => {
    const req = { session } as unknown as Request;
    const next = vi.fn() as unknown as NextFunction;
    headlessSessionExpiryMiddleware(req, {} as Response, next);
    return next;
};

describe('headlessSessionExpiryMiddleware', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('leaves ordinary sessions alone', () => {
        const cookie = { expires: new Date(1) };
        const next = run({ cookie });
        expect(next).toHaveBeenCalledWith();
        expect(cookie.expires).toEqual(new Date(1));
    });

    it('pins the cookie expiry so rolling cannot extend it', () => {
        vi.useFakeTimers({ now: 1_000 });
        const cookie = { expires: new Date(999_999) };
        const next = run({ headlessExpiresAt: 60_000, cookie });
        expect(next).toHaveBeenCalledWith();
        expect(cookie.expires).toEqual(new Date(60_000));
    });

    it('drops the session once its lifetime has passed', () => {
        vi.useFakeTimers({ now: 60_000 });
        const regenerate = vi.fn((cb: (err?: unknown) => void) => cb());
        const next = run({
            headlessExpiresAt: 60_000,
            cookie: {},
            regenerate,
        });
        expect(regenerate).toHaveBeenCalledOnce();
        expect(next).toHaveBeenCalledWith(undefined);
    });
});
