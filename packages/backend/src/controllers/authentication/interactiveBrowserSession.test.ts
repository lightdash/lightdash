import { ForbiddenError } from '@lightdash/common';
import type { Request, Response } from 'express';
import { lightdashConfig } from '../../config/lightdashConfig';
import { interactiveBrowserSessionOnly } from './middlewares';

const siteOrigin = new URL(lightdashConfig.siteUrl).origin;

const run = (origin: string | undefined, session: object = {}) => {
    const next = vi.fn();
    interactiveBrowserSessionOnly(
        {
            session,
            get: (name: string) =>
                ({ origin, host: new URL(siteOrigin).host })[
                    name.toLowerCase()
                ],
        } as unknown as Request,
        {} as Response,
        next,
    );
    return next;
};

describe('interactiveBrowserSessionOnly', () => {
    it('lets a request from the web app through', () => {
        expect(run(siteOrigin)).toHaveBeenCalledOnce();
    });

    it('lets a request that no browser sent through', () => {
        expect(run(undefined)).toHaveBeenCalledOnce();
    });

    it.each(['https://other.example.com', 'null'])(
        'refuses a request with origin %s',
        (origin) => {
            expect(() => run(origin)).toThrow(ForbiddenError);
        },
    );

    it('refuses a capture session', () => {
        expect(() =>
            run(siteOrigin, { captureExpiresAt: Date.now() + 60_000 }),
        ).toThrow(ForbiddenError);
    });

    it('refuses a capture session that runs as a service account', () => {
        expect(() =>
            run(siteOrigin, {
                headlessServiceAccount: {
                    userUuid: 'user-uuid',
                    serviceAccountUuid: 'service-account-uuid',
                },
            }),
        ).toThrow(ForbiddenError);
    });
});
