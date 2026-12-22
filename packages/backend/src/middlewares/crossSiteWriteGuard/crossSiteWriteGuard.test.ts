import { ForbiddenError } from '@lightdash/common';
import type { Request, Response } from 'express';
import {
    createCrossSiteWriteGuard,
    isCrossSiteRequest,
} from './crossSiteWriteGuard';

const siteUrl = 'https://lightdash.example';
const appOrigins = {
    siteUrl,
    internalLightdashHost: 'http://lightdash-backend:8080',
};

const request = (
    headers: Record<string, string>,
    { method = 'POST', signedIn = true, protocol = 'https' } = {},
) =>
    ({
        method,
        protocol,
        path: '/api/v1/invite-links',
        get: (name: string) => headers[name.toLowerCase()],
        isAuthenticated: () => signedIn,
    }) as unknown as Request;

describe('isCrossSiteRequest', () => {
    it.each([
        ['the browser says same-origin', { 'sec-fetch-site': 'same-origin' }],
        ['the user typed the address', { 'sec-fetch-site': 'none' }],
        [
            // The site URL can be wrong, or the app reached on another name.
            'the browser says same-origin and Origin is not the site URL',
            {
                'sec-fetch-site': 'same-origin',
                origin: 'https://other-name.example',
            },
        ],
        ['Origin is the site URL', { origin: siteUrl }],
        ['there is no browser header', {}],
    ])('is false when %s', (_label, headers) => {
        expect(isCrossSiteRequest(request(headers), appOrigins)).toBe(false);
    });

    it.each([
        ['the browser says cross-site', { 'sec-fetch-site': 'cross-site' }],
        ['the browser says same-site', { 'sec-fetch-site': 'same-site' }],
        [
            'the browser says cross-site and Origin claims the site URL',
            { 'sec-fetch-site': 'cross-site', origin: siteUrl },
        ],
        ['Origin is another site', { origin: 'https://attacker.example' }],
        [
            'Origin is another site and Host is the app',
            { origin: 'https://attacker.example', host: 'lightdash.example' },
        ],
        ['Origin is a sandboxed frame', { origin: 'null' }],
    ])('is true when %s', (_label, headers) => {
        expect(isCrossSiteRequest(request(headers), appOrigins)).toBe(true);
    });
});

describe('isCrossSiteRequest without Sec-Fetch-Site', () => {
    it('is false for the headless browser on its internal HTTP address', () => {
        expect(
            isCrossSiteRequest(
                request({
                    origin: 'http://lightdash-backend:8080',
                    host: 'lightdash-backend:8080',
                }),
                appOrigins,
            ),
        ).toBe(false);
    });

    it('is false on the host the request was sent to when the site URL names another', () => {
        expect(
            isCrossSiteRequest(
                request({
                    origin: 'https://other-name.example',
                    host: 'other-name.example',
                }),
                appOrigins,
            ),
        ).toBe(false);
    });

    it('is false on a plain-HTTP instance whose site URL names the wrong host', () => {
        expect(
            isCrossSiteRequest(
                request({
                    origin: 'http://10.0.0.5:8080',
                    host: '10.0.0.5:8080',
                }),
                {
                    siteUrl: 'http://localhost:8080',
                    internalLightdashHost: 'http://localhost:8080',
                },
            ),
        ).toBe(false);
    });

    it.each([
        [
            // Behind a proxy that ends TLS the connection is HTTP either way.
            'an HTTP origin on the site URL host',
            { origin: 'http://lightdash.example', host: 'lightdash.example' },
        ],
        [
            'an HTTP origin on the host the request was sent to',
            { origin: 'http://other-name.example', host: 'other-name.example' },
        ],
        [
            'another port on the internal address',
            {
                origin: 'http://lightdash-backend:9999',
                host: 'lightdash-backend:9999',
            },
        ],
    ])('is true for %s, whatever the connection scheme', (_label, headers) => {
        expect(
            isCrossSiteRequest(
                request(headers, { protocol: 'http' }),
                appOrigins,
            ),
        ).toBe(true);
        expect(
            isCrossSiteRequest(
                request(headers, { protocol: 'https' }),
                appOrigins,
            ),
        ).toBe(true);
    });
});

describe('createCrossSiteWriteGuard', () => {
    const guard = createCrossSiteWriteGuard(appOrigins);
    const crossSite = { origin: 'https://attacker.example' };

    const run = (req: Request) => {
        const next = vi.fn();
        guard(req, {} as Response, next);
        return next;
    };

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
        'refuses a cross-site %s on a signed-in session',
        (method) => {
            const next = run(request(crossSite, { method }));

            expect(next).toHaveBeenCalledWith(expect.any(ForbiddenError));
        },
    );

    it('lets a cross-site read through', () => {
        expect(
            run(request(crossSite, { method: 'GET' })),
        ).toHaveBeenCalledWith();
    });

    it('lets a cross-site write with no session through', () => {
        // Token and embed JWT clients on other origins.
        expect(
            run(request(crossSite, { signedIn: false })),
        ).toHaveBeenCalledWith();
    });

    it('lets a write from the app through', () => {
        expect(run(request({ origin: siteUrl }))).toHaveBeenCalledWith();
    });
});
