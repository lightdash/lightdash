import { AuthTokenPrefix } from '@lightdash/common';
import type { RequestHandler, Response } from 'express';

// MCP clients with static Bearer credentials cannot send the `ApiKey` scheme.
// Auth schemes are case-insensitive (RFC 7235), so match `bearer` in any case.
const bearerPersonalAccessTokenScheme = new RegExp(
    `^Bearer\\s+(?=${AuthTokenPrefix.PERSONAL_ACCESS_TOKEN})`,
    'i',
);

export const aliasMcpBearerPersonalAccessToken: RequestHandler = (
    req,
    _res,
    next,
) => {
    const { authorization } = req.headers;
    if (authorization) {
        req.headers.authorization = authorization.replace(
            bearerPersonalAccessTokenScheme,
            'ApiKey ',
        );
    }

    next();
};

export const MCP_PERSONAL_ACCESS_TOKEN_REFUSAL =
    'Personal access tokens cannot be used with MCP in this organization. Reconnect your MCP client to Lightdash with sign-in (OAuth). Personal access tokens still work for the CLI and the API.';

export const getMcpResourceMetadataChallenge = (siteUrl: string): string =>
    `Bearer resource_metadata="${siteUrl}/api/v1/oauth/.well-known/oauth-protected-resource"`;

// 401 with the OAuth challenge, so clients that can sign in start that flow
export const refuseMcpPersonalAccessToken = (
    res: Response,
    siteUrl: string,
): void => {
    res.set(
        'WWW-Authenticate',
        `${getMcpResourceMetadataChallenge(siteUrl)}, error="invalid_token", error_description="${MCP_PERSONAL_ACCESS_TOKEN_REFUSAL}"`,
    );
    res.status(401).json({ error: MCP_PERSONAL_ACCESS_TOKEN_REFUSAL });
};
