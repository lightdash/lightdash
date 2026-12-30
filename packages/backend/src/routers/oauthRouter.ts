/* eslint-disable @typescript-eslint/naming-convention */
import {
    AgentIdentityConnectEntryPoint,
    generateOAuthAuthorizePage,
    generateOAuthRedirectPage,
    getErrorMessage,
    isManagedSignInError,
    MOBILE_ORG_DISABLED_CODE,
    MOBILE_SIGN_IN_CODE_TOKEN_TYPE,
    OAuthIntrospectResponse,
    ParameterError,
    parseScopeString,
    TOKEN_EXCHANGE_GRANT_TYPE,
    type OAuthUserInfoResponse,
} from '@lightdash/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import express, { type Router } from 'express';
import { MobileOrgDisabledOAuthError } from '../auth/mobileAppAccess';
import {
    oauthApiResource,
    oauthMcpResource,
} from '../auth/oauthScopes/oauthResources';
import { refuseCapture } from '../auth/operationAccess/accessLimit';
import { requireOperationAccess } from '../auth/operationAccess/guardedOperations';
import {
    acceptAnyOAuthAudience,
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    unauthorisedWhileImpersonating,
} from '../controllers/authentication';
import Logger from '../logging/logger';
import {
    DEFAULT_OAUTH_CLIENT_ID,
    isMobileOAuthClient,
} from '../models/OAuth2Model';
import {
    oauthDynamicExpiryRefusals,
    oauthDynamicRegistrations,
} from '../prometheus/oauthRegistrationMetrics';
import { MobileSignInOAuthError } from '../services/MobileSignInService/MobileSignInOAuthError';
import { isClientIdMetadataDocumentUrl } from '../services/OAuthService/clientIdMetadataDocument';
import { InvalidRedirectUriError } from '../services/OAuthService/InvalidRedirectUriError';
import {
    getTokenRequestSourceProject,
    MobileSignInGrantError,
    setTokenRequestClientIp,
} from '../services/OAuthService/managedSignIn/microsoftTokenExchangeGrantType';
import {
    OAuthScope,
    OAuthService,
} from '../services/OAuthService/OAuthService';
import { getRequestClientAddress } from '../utils/requestClientAddress';
import { getRequestPathAndQuery } from '../utils/requestPathAndQuery';
import {
    handleAgentApprovalAuthorize,
    hasAgentApprovalParameter,
} from './agentConnectionApprovalAuthorize';

const oauthRouter: Router = express.Router({ mergeParams: true });

// Get OAuth service from request
function getOAuthService(req: express.Request): OAuthService {
    return req.services.getOauthService();
}

const getValidatedRedirectUrl = async (
    req: express.Request,
    params: { clientId: unknown; redirectUri: unknown },
): Promise<URL | null> => {
    const { clientId, redirectUri } = params;
    if (typeof clientId !== 'string' || typeof redirectUri !== 'string') {
        return null;
    }

    const isRegistered = await getOAuthService(req).validateRedirectUri(
        clientId,
        redirectUri,
        req.user?.userId && req.user.organizationUuid
            ? {
                  userId: req.user.userId,
                  organizationUuid: req.user.organizationUuid,
              }
            : null,
    );
    if (!isRegistered) {
        return null;
    }

    try {
        return new URL(redirectUri);
    } catch {
        return null;
    }
};

const sendInvalidRedirectResponse = (res: express.Response) =>
    res.status(400).json({
        error: 'invalid_request',
        error_description: 'Invalid client_id or redirect_uri',
    });

const refuseUnavailableDynamicRegistration = async (
    req: express.Request,
    res: express.Response,
    clientId: unknown,
): Promise<boolean> => {
    if (typeof clientId !== 'string' || !/^mcp-[\w-]{16}$/.test(clientId))
        return false;
    const status =
        await getOAuthService(req).getDynamicRegistrationStatus(clientId);
    if (status === 'active') return false;
    const expired = status === 'expired';
    Logger.info('oauth_client_authorization_refused', {
        clientId,
        reason: expired ? 'registration_expired' : 'unknown_client',
        method: req.method,
    });
    if (expired) oauthDynamicExpiryRefusals.inc();
    res.status(400).json({
        error: 'invalid_request',
        error_description: expired
            ? 'This connection request expired. Start again from your app.'
            : 'Unknown OAuth client. Start again from your app.',
    });
    return true;
};

const sendOAuthRedirectResponse = async (
    req: express.Request,
    res: express.Response,
    redirectUrl: URL,
    message: string,
) => {
    const user =
        req.user?.userId && req.user.organizationUuid ? req.user : null;
    if (await getOAuthService(req).isSecurityStrict(user))
        redirectUrl.searchParams.set(
            'iss',
            oauthApiResource(getOAuthService(req).getSiteUrl()),
        );
    res.set('Content-Type', 'text/html');
    return res.send(
        generateOAuthRedirectPage({
            redirectUrl: redirectUrl.toString(),
            message,
        }),
    );
};

type OAuthIdentity =
    | { missingField: string }
    | { userId: number; organizationUuid: string };

const resolveOAuthIdentity = (user: Express.User): OAuthIdentity => {
    if (!user.userId) return { missingField: 'userId' };
    if (!user.organizationUuid) return { missingField: 'organizationUuid' };
    return {
        userId: user.userId,
        organizationUuid: user.organizationUuid,
    };
};

const getInstanceHost = (req: express.Request): string => {
    const siteUrl = getOAuthService(req).getSiteUrl();
    try {
        return new URL(siteUrl).host;
    } catch {
        return siteUrl;
    }
};

const sendMissingOrganizationResponse = async (
    req: express.Request,
    res: express.Response,
    params: {
        missingField: string;
        clientId: unknown;
        redirectUri: unknown;
        state: unknown;
    },
) => {
    Logger.warn(
        `OAuth authorize rejected: the session user is missing ${params.missingField}`,
    );

    const redirectUrl = await getValidatedRedirectUrl(req, {
        clientId: params.clientId,
        redirectUri: params.redirectUri,
    });
    if (!redirectUrl) {
        return sendInvalidRedirectResponse(res);
    }

    const message = `Your account is not a member of an organization on ${getInstanceHost(
        req,
    )}. Sign in to the instance where you were invited.`;
    redirectUrl.searchParams.set('error', 'access_denied');
    redirectUrl.searchParams.set('error_description', message);
    if (typeof params.state === 'string' && params.state !== '') {
        redirectUrl.searchParams.set('state', params.state);
    }
    return sendOAuthRedirectResponse(req, res, redirectUrl, message);
};

const refuseDisabledMobileOrg = async (
    req: express.Request,
    res: express.Response,
    params: {
        clientId: unknown;
        redirectUri: unknown;
        state: unknown;
        organizationUuid: string;
    },
): Promise<boolean> => {
    if (
        typeof params.clientId !== 'string' ||
        !(await getOAuthService(req).isMobileAppAccessDenied(
            params.clientId,
            params.organizationUuid,
        ))
    )
        return false;
    const redirectUrl = await getValidatedRedirectUrl(req, {
        clientId: params.clientId,
        redirectUri: params.redirectUri,
    });
    if (!redirectUrl) {
        sendInvalidRedirectResponse(res);
        return true;
    }
    redirectUrl.searchParams.set('error', 'access_denied');
    redirectUrl.searchParams.set('error_description', MOBILE_ORG_DISABLED_CODE);
    if (isMobileOAuthClient(redirectUrl.href)) {
        redirectUrl.searchParams.set(
            'organization_uuid',
            params.organizationUuid,
        );
    }
    if (typeof params.state === 'string' && params.state !== '') {
        redirectUrl.searchParams.set('state', params.state);
    }
    await sendOAuthRedirectResponse(
        req,
        res,
        redirectUrl,
        'The mobile app is turned off for your organization. Redirecting you back to the app...',
    );
    return true;
};

// An authorization code issued here would belong to the impersonated user.
oauthRouter.use('/authorize', unauthorisedWhileImpersonating);
// Demo mode shares one logged-in user, so it must not mint OAuth grants.
oauthRouter.use('/authorize', unauthorisedInDemo);
// Nor may a capture session, whatever its enforcement.
const refuseCaptureGrant: express.RequestHandler = (req, _res, next) => {
    try {
        if (req.user) refuseCapture(req.user.ability, 'create', 'OAuthGrant');
        next();
    } catch (error) {
        next(error);
    }
};
// The consent page must not be framed, whatever the instance's CSP mode.
oauthRouter.use('/authorize', (_req, res, next) => {
    res.set('X-Frame-Options', 'DENY');
    res.append('Content-Security-Policy', "frame-ancestors 'none'");
    next();
});

// Only the consent page on this site may post a consent decision.
const isSiteOrigin = (req: express.Request): boolean => {
    try {
        return (
            req.get('origin') ===
            new URL(getOAuthService(req).getSiteUrl()).origin
        );
    } catch {
        return false;
    }
};

// Get authorization - use OAuth2Server
oauthRouter.get('/authorize', refuseCaptureGrant, async (req, res, next) => {
    try {
        if (
            hasAgentApprovalParameter(req) &&
            (await handleAgentApprovalAuthorize(req, res))
        )
            return;
        const loginUrl = `/login?redirect=${encodeURIComponent(
            getRequestPathAndQuery(req),
        )}`;
        if (!req.user) {
            return res.redirect(loginUrl);
        }
        // Refuses a deactivated user and ends its session
        if (!req.user.isActive) return isAuthenticated(req, res, next);
        const {
            client_id,
            redirect_uri,
            scope,
            state,
            code_challenge,
            code_challenge_method,
        } = req.query;
        if (
            typeof client_id !== 'string' ||
            typeof redirect_uri !== 'string' ||
            !client_id ||
            !redirect_uri
        ) {
            return res.status(400).send('Missing required parameters');
        }

        if (await refuseUnavailableDynamicRegistration(req, res, client_id))
            return undefined;

        const identity = resolveOAuthIdentity(req.user);
        if ('missingField' in identity) {
            return await sendMissingOrganizationResponse(req, res, {
                missingField: identity.missingField,
                clientId: client_id,
                redirectUri: redirect_uri,
                state,
            });
        }

        if (
            await refuseDisabledMobileOrg(req, res, {
                clientId: client_id,
                redirectUri: redirect_uri,
                state,
                organizationUuid: identity.organizationUuid,
            })
        )
            return undefined;

        if (
            ((await getOAuthService(req).isSecurityStrict(req.user)) ||
                isClientIdMetadataDocumentUrl(String(client_id))) &&
            !(await getValidatedRedirectUrl(req, {
                clientId: client_id,
                redirectUri: redirect_uri,
            }))
        )
            return sendInvalidRedirectResponse(res);

        let resource: string | null;
        try {
            resource = await getOAuthService(req).getAuthorizationResource(
                new OAuth2Server.Request(req),
                identity,
            );
        } catch (error) {
            const redirectUrl = await getValidatedRedirectUrl(req, {
                clientId: client_id,
                redirectUri: redirect_uri,
            });
            if (!redirectUrl) return sendInvalidRedirectResponse(res);
            redirectUrl.searchParams.set(
                'error',
                error instanceof OAuth2Server.OAuthError
                    ? error.name
                    : 'server_error',
            );
            if (typeof state === 'string' && state !== '')
                redirectUrl.searchParams.set('state', state);
            return await sendOAuthRedirectResponse(
                req,
                res,
                redirectUrl,
                'An error occurred. Redirecting you back to your application...',
            );
        }

        const requestedScope = String(
            (Array.isArray(scope) ? scope.join(' ') : scope) ?? '',
        ).trim();
        const resolvedScope = await getOAuthService(
            req,
        ).resolveAuthorizationScope(
            String(client_id),
            requestedScope ? requestedScope.split(/\s+/) : [],
            {
                userUuid: req.user.userUuid ?? null,
                organizationUuid: identity.organizationUuid,
            },
        );
        if (resolvedScope === false) {
            const redirectUrl = await getValidatedRedirectUrl(req, {
                clientId: client_id,
                redirectUri: redirect_uri,
            });
            if (!redirectUrl) return sendInvalidRedirectResponse(res);
            redirectUrl.searchParams.set('error', 'invalid_scope');
            if (typeof state === 'string' && state !== '')
                redirectUrl.searchParams.set('state', state);
            return await sendOAuthRedirectResponse(
                req,
                res,
                redirectUrl,
                'The requested permissions are not valid for this application. Redirecting you back to your application...',
            );
        }

        // Render authorize page using Handlebars template
        const scopeString = resolvedScope.join(' ');
        const client = await getOAuthService(req).getConsentClientIdentity(
            client_id,
            redirect_uri,
            identity,
        );
        const prompt = await req.services
            .getAiAccessService()
            .getAgentConnectPrompt(req.user);
        const authorizeUrl = new URL(
            getRequestPathAndQuery(req),
            getOAuthService(req).getSiteUrl(),
        );
        authorizeUrl.searchParams.delete('error');
        const connectParams = new URLSearchParams({
            redirect: authorizeUrl.href,
            entryPoint: scopeString
                .split(/\s+/)
                .some(
                    (value) =>
                        value === OAuthScope.MCP_READ ||
                        value === OAuthScope.MCP_WRITE,
                )
                ? AgentIdentityConnectEntryPoint.MCP_CONSENT
                : AgentIdentityConnectEntryPoint.OAUTH_CONSENT,
        });
        if (prompt.required) connectParams.set('project', prompt.projectUuid);
        res.set('Content-Type', 'text/html');
        return res.send(
            generateOAuthAuthorizePage({
                action: '/api/v1/oauth/authorize',
                client_id: client_id as string,
                client,
                redirect_uri,
                scope: scopeString,
                scopes: parseScopeString(scopeString),
                user: {
                    firstName: req.user.firstName,
                    lastName: req.user.lastName,
                    email: req.user.email ?? null,
                    organizationName: req.user.organizationName ?? '',
                },
                loginUrl,
                agentConnect: prompt.required
                    ? {
                          url: `/api/v1/login/snowflake-ai?${connectParams}`,
                          reason: prompt.reason,
                          error:
                              typeof req.query.error === 'string'
                                  ? req.query.error
                                  : null,
                      }
                    : null,
                hiddenInputs: [
                    ...(resource === null
                        ? []
                        : [{ name: 'resource', value: resource }]),
                    {
                        name: 'response_type',
                        value: (req.query.response_type ||
                            req.body.response_type ||
                            'code') as string,
                    },
                    {
                        name: 'client_id',
                        value: client_id as string,
                    },
                    {
                        name: 'redirect_uri',
                        value: redirect_uri as string,
                    },
                    {
                        name: 'scope',
                        value: scopeString,
                    },
                    {
                        name: 'state',
                        value: (state || '') as string,
                    },
                    {
                        name: 'code_challenge',
                        value: (code_challenge || '') as string,
                    },
                    {
                        name: 'code_challenge_method',
                        value: (code_challenge_method || '') as string,
                    },
                ],
            }),
        );
    } catch (error) {
        return next(error);
    }
});

oauthRouter.post('/authorize', refuseCaptureGrant, async (req, res, next) => {
    try {
        if (
            hasAgentApprovalParameter(req) &&
            (await handleAgentApprovalAuthorize(req, res))
        )
            return;
        if (!req.user) {
            return res.status(401).send('Unauthorized');
        }
        if (!req.user.isActive) return isAuthenticated(req, res, next);
        if (!isSiteOrigin(req)) {
            Logger.warn(
                'OAuth consent refused: the request did not come from this site',
            );
            return res.status(403).json({
                error: 'access_denied',
                error_description:
                    "Consent must be given on this site's authorization page",
            });
        }
        const identity = resolveOAuthIdentity(req.user);
        if ('missingField' in identity) {
            return await sendMissingOrganizationResponse(req, res, {
                missingField: identity.missingField,
                clientId: req.body.client_id,
                redirectUri: req.body.redirect_uri,
                state: req.body.state,
            });
        }

        if (
            await refuseDisabledMobileOrg(req, res, {
                clientId: req.body.client_id,
                redirectUri: req.body.redirect_uri,
                state: req.body.state,
                organizationUuid: identity.organizationUuid,
            })
        )
            return undefined;

        if (
            await refuseUnavailableDynamicRegistration(
                req,
                res,
                req.body.client_id,
            )
        )
            return undefined;
        const redirectUrl = await getValidatedRedirectUrl(req, {
            clientId: req.body.client_id,
            redirectUri: req.body.redirect_uri,
        });
        if (!redirectUrl) {
            return sendInvalidRedirectResponse(res);
        }

        // Only the Authorize button grants access; anything else is a denial.
        if (req.body.approve !== 'true') {
            redirectUrl.searchParams.set('error', 'access_denied');
            if (req.body.state) {
                redirectUrl.searchParams.set('state', req.body.state);
            }
            return await sendOAuthRedirectResponse(
                req,
                res,
                redirectUrl,
                'Access denied. Redirecting you back to your application...',
            );
        }

        // Normalize scope parameter directly on the request object
        if (req.body.scope && Array.isArray(req.body.scope)) {
            req.body.scope = req.body.scope.join(' ');
        }
        if (req.query.scope && Array.isArray(req.query.scope)) {
            req.query.scope = req.query.scope.join(' ');
        }

        const oauthService = getOAuthService(req);
        const oauthReq = new OAuth2Server.Request(req);
        const oauthRes = new OAuth2Server.Response(res);
        try {
            const authorizationCode = await oauthService.authorize(
                oauthReq,
                oauthRes,
                {
                    userId: identity.userId,
                    userUuid: req.user.userUuid,
                    organizationUuid: identity.organizationUuid,
                },
            );
            redirectUrl.searchParams.set(
                'code',
                authorizationCode.authorizationCode,
            );
            if (req.body.state) {
                redirectUrl.searchParams.set('state', req.body.state);
            }

            return await sendOAuthRedirectResponse(
                req,
                res,
                redirectUrl,
                'Redirecting you back to your application...',
            );
        } catch (error) {
            if (
                await refuseUnavailableDynamicRegistration(
                    req,
                    res,
                    req.body.client_id,
                )
            )
                return undefined;
            Logger.error(`Authorization error: ${error}`);
            const errorUrl = new URL(req.body.redirect_uri);
            const strict = await oauthService.isSecurityStrict(req.user);
            errorUrl.searchParams.set(
                'error',
                strict && error instanceof OAuth2Server.OAuthError
                    ? error.name
                    : 'server_error',
            );
            if (req.body.state) {
                errorUrl.searchParams.set('state', req.body.state);
            }
            return await sendOAuthRedirectResponse(
                req,
                res,
                errorUrl,
                'An error occurred. Redirecting you back to your application...',
            );
        }
    } catch (error) {
        return next(error);
    }
});

// Post token - use OAuth2Server
oauthRouter.post('/token', async (req, res, next) => {
    const oauthService = getOAuthService(req);

    const oauthReq = new OAuth2Server.Request(req);
    if (req.body?.subject_token_type === MOBILE_SIGN_IN_CODE_TOKEN_TYPE) {
        setTokenRequestClientIp(
            oauthReq,
            req.services.getMobileSignInService().getClientAddress(req),
        );
    } else {
        const clientAddress = getRequestClientAddress(req);
        if (clientAddress) setTokenRequestClientIp(oauthReq, clientAddress);
    }
    const oauthRes = new OAuth2Server.Response(res);

    try {
        const token = await oauthService.token(oauthReq, oauthRes);
        const sourceProjectUuid = getTokenRequestSourceProject(oauthReq);
        res.json({
            access_token: token.accessToken,
            token_type: 'Bearer',
            expires_in: token.accessTokenExpiresAt
                ? Math.floor(
                      (token.accessTokenExpiresAt.getTime() - Date.now()) /
                          1000,
                  )
                : undefined,
            ...(token.sessionExpiresAt == null
                ? {}
                : {
                      session_expires_in: Math.floor(
                          (token.sessionExpiresAt.getTime() - Date.now()) /
                              1000,
                      ),
                  }),
            refresh_token: token.refreshToken,
            scope: Array.isArray(token.scope)
                ? token.scope.join(' ')
                : token.scope,
            ...(req.body?.grant_type === TOKEN_EXCHANGE_GRANT_TYPE &&
            req.body?.subject_token_type === MOBILE_SIGN_IN_CODE_TOKEN_TYPE &&
            (req.body?.include_source_project === true ||
                req.body?.include_source_project === 'true') &&
            sourceProjectUuid
                ? { source_project_uuid: sourceProjectUuid }
                : {}),
        });
    } catch (error) {
        if (error instanceof MobileOrgDisabledOAuthError) {
            res.status(error.code).json(error.toJSON());
            return;
        }
        Logger.error(`Token endpoint error: ${error}`);
        if (error instanceof MobileSignInGrantError) {
            if (error.retryAfterSeconds !== undefined) {
                res.set('Retry-After', String(error.retryAfterSeconds));
            }
            res.status(error.code).json({
                error: error.name,
                ...(error.message === error.name
                    ? {}
                    : { error_description: error.message }),
                ...(error.organizationUuid === undefined
                    ? {}
                    : { organization_uuid: error.organizationUuid }),
            });
            return;
        }
        const errorMessage =
            error instanceof Error ? error.message : 'Unknown error';

        // Return 401 for authentication errors, 400 for other errors
        const isAuthenticationError =
            !(
                error instanceof OAuth2Server.OAuthError &&
                error.name === 'invalid_target'
            ) &&
            !isManagedSignInError(errorMessage) &&
            (errorMessage.includes('Invalid') ||
                errorMessage.includes('required'));
        const statusCode = isAuthenticationError ? 401 : 400;
        res.status(statusCode).json(
            error instanceof OAuth2Server.OAuthError
                ? { error: error.name, error_description: errorMessage }
                : { error: errorMessage },
        );
    }
});

const sendMobileSignInError = (
    res: express.Response,
    error: unknown,
    operation: 'claim' | 'cancel',
) => {
    if (error instanceof MobileSignInOAuthError) {
        if (error.retryAfterSeconds !== undefined) {
            res.set('Retry-After', String(error.retryAfterSeconds));
        }
        res.status(error.statusCode).json(error.toJSON());
        return;
    }
    Logger.error(`Mobile sign-in ${operation} error: ${error}`);
    res.status(500).json({ error: 'server_error' });
};

oauthRouter.post('/mobile-sign-in/claim', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const mobileSignInService = req.services.getMobileSignInService();
        const claim = await mobileSignInService.claim(req.body ?? {}, {
            ip: mobileSignInService.getClientAddress(req),
            userAgent: req.get('user-agent') ?? undefined,
        });
        res.json(claim);
    } catch (error) {
        sendMobileSignInError(res, error, 'claim');
    }
});

oauthRouter.post('/mobile-sign-in/cancel', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const mobileSignInService = req.services.getMobileSignInService();
        await mobileSignInService.cancelFromPhone(req.body ?? {}, {
            ip: mobileSignInService.getClientAddress(req),
            userAgent: req.get('user-agent') ?? undefined,
        });
        res.json({});
    } catch (error) {
        sendMobileSignInError(res, error, 'cancel');
    }
});

// Token introspection endpoint
// NOTE: RFC 7662 specifies that introspection should accept client credentials (client_id + client_secret),
// but we intentionally require a user session (req.user) instead. This is more restrictive than spec —
// MCP clients with valid OAuth tokens cannot introspect their own tokens, only session-authenticated users can.
// If MCP clients need introspection in the future, this should be updated to accept client credentials auth.
oauthRouter.post('/introspect', async (req, res) => {
    const { token } = req.body;

    if (!req.user) {
        return res.status(401).json({ error: 'invalid_request' });
    }
    if (!token) {
        return res.status(400).json({ error: 'invalid_request' });
    }

    try {
        const oauthService = getOAuthService(req);
        const oauthReq = new OAuth2Server.Request(req);
        const oauthRes = new OAuth2Server.Response(res);

        // Try to authenticate the token
        const tokenData = await oauthService.authenticate(oauthReq, oauthRes);
        if (tokenData && tokenData.accessTokenExpiresAt) {
            const introspectResponse: OAuthIntrospectResponse = {
                active: true,
                scope: Array.isArray(tokenData.scope)
                    ? tokenData.scope.join(' ')
                    : tokenData.scope,
                token_type: 'access_token',
                exp: Math.floor(
                    tokenData.accessTokenExpiresAt.getTime() / 1000, // Token expires timestamp
                ),
                iat: Math.floor(
                    tokenData.accessTokenExpiresAt.getTime() / 1000 - 3600, // issued at: token created timestamp
                ),
                sub: tokenData.user.userUuid, // subject: Unique user identifier
                aud: tokenData.client.id, // audience: Client identifier
                iss: 'lightdash', // issuer
                jti: tokenData.accessToken, // JWT ID: Unique token identifier
                client_id: DEFAULT_OAUTH_CLIENT_ID,
                username: tokenData.user.userUuid,
            };
            return res.json(introspectResponse);
        }

        return res.json({ active: false });
    } catch (error) {
        Logger.error(`Introspection error: ${error}`);
        return res.json({ active: false });
    }
});

// Token revocation endpoint
oauthRouter.post('/revoke', async (req, res) => {
    const { token } = req.body;

    if (!token) {
        return res.status(400).json({ error: 'invalid_request' });
    }

    try {
        const oauthService = getOAuthService(req);
        await oauthService.revokeToken(token);
    } catch (error) {
        if (!(error instanceof OAuth2Server.OAuthError)) {
            Logger.error(`Revocation error: ${error}`);
            return res.status(500).json({ error: 'server_error' });
        }
    }
    return res.status(200).send();
});

// Registration is open to anyone, so each attempt is logged with who made it.
const describeRegistrationRequest = (req: express.Request) => {
    const { client_name: clientName, redirect_uris: redirectUris } =
        req.body ?? {};
    return {
        clientName: String(clientName ?? '').slice(0, 255),
        redirectUris: (Array.isArray(redirectUris) ? redirectUris : [])
            .slice(0, 10)
            .map((uri) => String(uri).slice(0, 255)),
        ip: getRequestClientAddress(req) ?? null,
        userAgent: req.get('user-agent')?.slice(0, 255) ?? null,
    };
};

// Dynamic Client Registration endpoint (RFC 7591)
// Used by MCP clients to self-register — must remain unauthenticated
oauthRouter.post('/register', unauthorisedInDemo, async (req, res) => {
    try {
        const { client_name, redirect_uris, scope, grantTypes } =
            req.body ?? {};

        if (!client_name || !redirect_uris || !Array.isArray(redirect_uris)) {
            throw new ParameterError(
                'client_name and redirect_uris are required',
            );
        }
        if (redirect_uris.some((uri) => typeof uri !== 'string')) {
            throw new ParameterError(
                'redirect_uris must be an array of strings',
            );
        }

        // Security alerts match this line, so keep its wording.
        Logger.info(
            `Registering Oauth client ${client_name} with redirect_uris ${redirect_uris} and scopes ${scope}`,
        );

        const scopes = typeof scope === 'string' ? scope.split(' ') : [];

        const client = await getOAuthService(req).registerClient({
            clientName: client_name,
            redirectUris: redirect_uris,
            grantTypes,
            scopes,
        });

        Logger.info('oauth_client_registered', {
            ...describeRegistrationRequest(req),
            clientId: client.clientId,
        });
        oauthDynamicRegistrations.inc();

        return res.status(201).json({
            client_id: client.clientId,
            client_secret: client.clientSecret,
            client_name: client.clientName,
            redirect_uris: client.redirectUris,
            grant_types: client.grantTypes,
            scope: client.scopes.join(' '),
            client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
        });
    } catch (error) {
        if (error instanceof ParameterError) {
            Logger.info('oauth_client_registration_refused', {
                ...describeRegistrationRequest(req),
                reason: error.message,
            });
            return res.status(400).json({
                error:
                    error instanceof InvalidRedirectUriError
                        ? 'invalid_redirect_uri'
                        : 'invalid_client_metadata',
                error_description: error.message,
            });
        }
        Logger.error(`Client registration error: ${getErrorMessage(error)}`);
        return res.status(500).json({
            error: 'server_error',
            error_description:
                'Internal server error during client registration',
        });
    }
});

// UserInfo endpoint (OpenID Connect)
oauthRouter.get(
    '/userinfo',
    acceptAnyOAuthAudience,
    allowApiKeyAuthentication,
    requireOperationAccess('oauthRouter GET /userinfo'),
    isAuthenticated,
    async (req, res) => {
        const user = req.user!;
        const userInfo: OAuthUserInfoResponse = {
            sub: user.userUuid,
            name: `${user.firstName} ${user.lastName}`.trim(),
            given_name: user.firstName,
            family_name: user.lastName,
            email: user.email,
            email_verified: true,
            organization_uuid: user.organizationUuid,
            organization_name: user.organizationName,
        };
        return res.json(userInfo);
    },
);

// Client management endpoints (admin UI)
oauthRouter.get(
    '/clients',
    allowApiKeyAuthentication,
    isAuthenticated,
    async (req, res, next) => {
        try {
            const oauthService = getOAuthService(req);
            const clients = await oauthService.listClients(req.account!);
            return res.json({ status: 'ok', results: clients });
        } catch (error) {
            return next(error);
        }
    },
);

oauthRouter.post(
    '/clients',
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        try {
            const { clientName, redirectUris } = req.body;
            const oauthService = getOAuthService(req);
            const client = await oauthService.createAdminClient(req.account!, {
                clientName,
                redirectUris,
            });
            return res.status(201).json({ status: 'ok', results: client });
        } catch (error) {
            return next(error);
        }
    },
);

oauthRouter.patch(
    '/clients/:clientId',
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        try {
            const { clientId } = req.params;
            const { clientName, redirectUris } = req.body;
            const oauthService = getOAuthService(req);
            const client = await oauthService.updateClient(
                req.account!,
                clientId,
                { clientName, redirectUris },
            );
            return res.json({ status: 'ok', results: client });
        } catch (error) {
            return next(error);
        }
    },
);

oauthRouter.delete(
    '/clients/:clientId',
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        try {
            const { clientId } = req.params;
            const oauthService = getOAuthService(req);
            await oauthService.deleteClient(req.account!, clientId);
            return res.json({ status: 'ok', results: undefined });
        } catch (error) {
            return next(error);
        }
    },
);

// OAuth2 Discovery endpoint
// This endpoint is used by MCP clients and other OAuth clients to discover the OAuth2 server
export function oauthConfig(baseUrl: string, strict = false) {
    const issuer = strict ? oauthApiResource(baseUrl) : baseUrl;
    return {
        issuer,
        authorization_endpoint: `${issuer}/api/v1/oauth/authorize`,
        token_endpoint: `${issuer}/api/v1/oauth/token`,
        introspection_endpoint: `${issuer}/api/v1/oauth/introspect`,
        revocation_endpoint: `${issuer}/api/v1/oauth/revoke`,
        registration_endpoint: `${issuer}/api/v1/oauth/register`,
        userinfo_endpoint: `${issuer}/api/v1/oauth/userinfo`,
        response_types_supported: ['code'],
        grant_types_supported: [
            'authorization_code',
            'refresh_token',
            ...(strict ? [] : ['client_credentials']),
        ],
        token_endpoint_auth_methods_supported: [
            'client_secret_basic',
            'client_secret_post',
            'none',
        ],
        client_id_metadata_document_supported: true,
        code_challenge_methods_supported: ['S256'],
        scopes_supported: [
            OAuthScope.READ,
            OAuthScope.WRITE,
            OAuthScope.MCP_READ,
            OAuthScope.MCP_WRITE,
        ],
        pkce_required: strict,
        ...(strict
            ? { authorization_response_iss_parameter_supported: true }
            : {}),
    };
}

// Export the handler for reuse at root level
export const oauthAuthorizationServerHandler = async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
) => {
    try {
        const baseUrl = getOAuthService(req).getSiteUrl();
        return res.json(
            oauthConfig(
                baseUrl,
                await getOAuthService(req).isSecurityStrict(null),
            ),
        );
    } catch (error) {
        return next(error);
    }
};

oauthRouter.get(
    '/.well-known/oauth-authorization-server',
    oauthAuthorizationServerHandler,
);

// MCP server discovery endpoint
// This endpoint is used to discover the MCP server
// Required by some tools
oauthRouter.get(
    '/.well-known/oauth-authorization-server/api/v1/mcp',
    oauthAuthorizationServerHandler,
);

// OAuth2 Protected Resource configuration
export function oauthProtectedResourceConfig(baseUrl: string) {
    return {
        resource: `${baseUrl}/api/v1/mcp`,
        authorization_servers: [baseUrl],
        bearer_methods_supported: ['header'],
        scopes_supported: [
            OAuthScope.READ,
            OAuthScope.WRITE,
            OAuthScope.MCP_READ,
            OAuthScope.MCP_WRITE,
        ],
        resource_documentation: `${baseUrl}/api/v1/oauth/.well-known/oauth-authorization-server`,
        introspection_endpoint: `${baseUrl}/api/v1/oauth/introspect`,
        revocation_endpoint: `${baseUrl}/api/v1/oauth/revoke`,
    };
}

// OAuth2 Protected Resource Discovery endpoint
// This endpoint provides metadata about the protected resource server
// This will be requested by the MCP client if authentication fails,
// The endpoint is provided by the returnHeaderIfUnauthenticated method in mcpRouter.ts
// Export the handler for reuse at root level
export const oauthProtectedResourceHandler = async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
) => {
    try {
        const baseUrl = getOAuthService(req).getSiteUrl();
        const strict = await getOAuthService(req).isSecurityStrict(null);
        return res.json(
            strict
                ? {
                      ...oauthProtectedResourceConfig(
                          oauthApiResource(baseUrl),
                      ),
                      resource: oauthMcpResource(baseUrl),
                  }
                : oauthProtectedResourceConfig(baseUrl),
        );
    } catch (error) {
        return next(error);
    }
};

oauthRouter.get(
    '/.well-known/oauth-protected-resource',
    oauthProtectedResourceHandler,
);

// MCP server protected resource discovery endpoint
// This endpoint is used to discover the protected resource for MCP
// Required by some MCP clients
oauthRouter.get(
    '/.well-known/oauth-protected-resource/api/v1/mcp',
    oauthProtectedResourceHandler,
);

export default oauthRouter;
