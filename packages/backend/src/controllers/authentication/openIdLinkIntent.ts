import {
    AuthorizationError,
    OpenIdIdentityIssuerType,
    ParameterError,
} from '@lightdash/common';
import type { RequestHandler } from 'express';

export const OPEN_ID_LINK_INTENT_TTL_MS = 10 * 60 * 1000;

const LINKABLE_ISSUER_TYPES = [
    OpenIdIdentityIssuerType.GOOGLE,
    OpenIdIdentityIssuerType.OKTA,
    OpenIdIdentityIssuerType.ONELOGIN,
    OpenIdIdentityIssuerType.AZUREAD,
    OpenIdIdentityIssuerType.GENERIC_OIDC,
] as const;

type LinkableIssuerType = (typeof LINKABLE_ISSUER_TYPES)[number];

export type OpenIdLinkIntent = {
    userUuid: string;
    issuerType: LinkableIssuerType;
    expiresAt: number;
};

const isLinkableIssuerType = (value: unknown): value is LinkableIssuerType =>
    LINKABLE_ISSUER_TYPES.some((issuerType) => issuerType === value);

export const createOpenIdLinkIntent: RequestHandler = (req, res, next) => {
    if (!req.user) {
        next(new AuthorizationError('You must be logged in'));
        return;
    }
    const issuerType: unknown = req.body?.issuerType;
    if (!isLinkableIssuerType(issuerType)) {
        next(new ParameterError('Unsupported sign-in method'));
        return;
    }
    req.session.openIdLinkIntent = {
        userUuid: req.user.userUuid,
        issuerType,
        expiresAt: Date.now() + OPEN_ID_LINK_INTENT_TTL_MS,
    };
    res.json({ status: 'ok', results: undefined });
};

export const consumeOpenIdLinkIntent = (
    req: Express.Request,
    issuerType: OpenIdIdentityIssuerType,
): boolean => {
    const intent = req.session.openIdLinkIntent;
    req.session.openIdLinkIntent = undefined;
    return (
        intent !== undefined &&
        req.user !== undefined &&
        intent.userUuid === req.user.userUuid &&
        intent.issuerType === issuerType &&
        intent.expiresAt > Date.now()
    );
};
