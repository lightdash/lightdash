import { type NextFunction, type Request, type Response } from 'express';
import { setDefaultCacheControl } from './defaultCacheControl';

describe('setDefaultCacheControl', () => {
    it('marks the response private and passes the request on', () => {
        const headers: Record<string, string> = {};
        const res = {
            setHeader: (name: string, value: string) => {
                headers[name] = value;
            },
        } as unknown as Response;
        const next = vi.fn() as unknown as NextFunction;

        setDefaultCacheControl({} as Request, res, next);

        expect(headers).toEqual({ 'Cache-Control': 'private' });
        expect(next).toHaveBeenCalledTimes(1);
    });
});
