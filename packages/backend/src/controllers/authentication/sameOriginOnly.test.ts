import { ForbiddenError } from '@lightdash/common';
import type { Request, Response } from 'express';
import { lightdashConfig } from '../../config/lightdashConfig';
import { sameOriginOnly } from './middlewares';

const siteOrigin = new URL(lightdashConfig.siteUrl).origin;

const run = (headers: Record<string, string>) => {
    const next = vi.fn();
    const req = {
        get: (name: string) => headers[name.toLowerCase()],
    } as unknown as Request;
    sameOriginOnly(req, {} as Response, next);
    return next;
};

describe('sameOriginOnly', () => {
    it('lets a request from the app through', () => {
        expect(run({ origin: siteOrigin })).toHaveBeenCalledOnce();
    });

    it('lets a client that is not a browser through', () => {
        expect(run({})).toHaveBeenCalledOnce();
    });

    it.each([
        ['another site', { origin: 'https://attacker.example' }],
        ['a sandboxed frame', { origin: 'null' }],
        ['another site with no Origin', { 'sec-fetch-site': 'cross-site' }],
        ['a sibling subdomain', { 'sec-fetch-site': 'same-site' }],
    ])('refuses a request from %s', (_label, headers) => {
        expect(() => run(headers)).toThrow(ForbiddenError);
    });

    it('lets a same-origin request without Origin through', () => {
        expect(run({ 'sec-fetch-site': 'same-origin' })).toHaveBeenCalledOnce();
    });
});
