import {
    AuthorizationError,
    OpenIdIdentityIssuerType,
    ParameterError,
} from '@lightdash/common';
import type { Request, Response } from 'express';
import {
    consumeOpenIdLinkIntent,
    createOpenIdLinkIntent,
    OPEN_ID_LINK_INTENT_TTL_MS,
    type OpenIdLinkIntent,
} from './openIdLinkIntent';

const user = { userUuid: 'user-uuid' } as Express.User;

const buildRequest = (
    overrides: {
        user?: Express.User;
        body?: unknown;
        openIdLinkIntent?: OpenIdLinkIntent;
    } = {},
) =>
    ({
        user: 'user' in overrides ? overrides.user : user,
        body: overrides.body,
        session: { openIdLinkIntent: overrides.openIdLinkIntent },
    }) as unknown as Request;

const runCreate = (req: Request) => {
    const res = { json: vi.fn() } as unknown as Response;
    const next = vi.fn();
    createOpenIdLinkIntent(req, res, next);
    return { res, next };
};

const validIntent = (
    overrides: Partial<OpenIdLinkIntent> = {},
): OpenIdLinkIntent => ({
    userUuid: 'user-uuid',
    issuerType: OpenIdIdentityIssuerType.GENERIC_OIDC,
    expiresAt: Date.now() + OPEN_ID_LINK_INTENT_TTL_MS,
    ...overrides,
});

describe('createOpenIdLinkIntent', () => {
    it('stores an intent for the current user and provider', () => {
        const req = buildRequest({
            body: { issuerType: OpenIdIdentityIssuerType.OKTA },
        });
        const { res, next } = runCreate(req);

        expect(next).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith({
            status: 'ok',
            results: undefined,
        });
        expect(req.session.openIdLinkIntent).toEqual({
            userUuid: 'user-uuid',
            issuerType: OpenIdIdentityIssuerType.OKTA,
            expiresAt: expect.any(Number),
        });
    });

    it('rejects a request without a JSON provider', () => {
        const req = buildRequest({ body: {} });
        const { next } = runCreate(req);

        expect(next).toHaveBeenCalledWith(expect.any(ParameterError));
        expect(req.session.openIdLinkIntent).toBeUndefined();
    });

    it('rejects a provider that cannot be added from settings', () => {
        const req = buildRequest({
            body: { issuerType: OpenIdIdentityIssuerType.SLACK },
        });
        const { next } = runCreate(req);

        expect(next).toHaveBeenCalledWith(expect.any(ParameterError));
        expect(req.session.openIdLinkIntent).toBeUndefined();
    });

    it('rejects a request without a user', () => {
        const req = buildRequest({
            user: undefined,
            body: { issuerType: OpenIdIdentityIssuerType.OKTA },
        });
        const { next } = runCreate(req);

        expect(next).toHaveBeenCalledWith(expect.any(AuthorizationError));
        expect(req.session.openIdLinkIntent).toBeUndefined();
    });
});

describe('consumeOpenIdLinkIntent', () => {
    it('confirms a matching intent once', () => {
        const req = buildRequest({ openIdLinkIntent: validIntent() });

        expect(
            consumeOpenIdLinkIntent(req, OpenIdIdentityIssuerType.GENERIC_OIDC),
        ).toBe(true);
        expect(
            consumeOpenIdLinkIntent(req, OpenIdIdentityIssuerType.GENERIC_OIDC),
        ).toBe(false);
    });

    it.each([
        ['no intent', undefined, user],
        ['another user', validIntent({ userUuid: 'other-uuid' }), user],
        [
            'another provider',
            validIntent({ issuerType: OpenIdIdentityIssuerType.OKTA }),
            user,
        ],
        ['an expired intent', validIntent({ expiresAt: Date.now() - 1 }), user],
        ['no logged-in user', validIntent(), undefined],
    ])('does not confirm %s', (_label, openIdLinkIntent, requestUser) => {
        const req = buildRequest({ openIdLinkIntent, user: requestUser });

        expect(
            consumeOpenIdLinkIntent(req, OpenIdIdentityIssuerType.GENERIC_OIDC),
        ).toBe(false);
        expect(req.session.openIdLinkIntent).toBeUndefined();
    });
});
