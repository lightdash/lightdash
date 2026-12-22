import {
    assertRegisteredAccount,
    LightdashMode,
    type SessionUser,
} from '@lightdash/common';
import express, { type Router } from 'express';
import { validate as isValidUuid } from 'uuid';
import { toSessionUser } from '../auth/account';
import { lightdashConfig } from '../config/lightdashConfig';
import {
    consumeMcpOAuthSessionNonce,
    saveExpressSession,
    startSessionBoundMcpOAuth,
} from '../ee/services/ai/mcpOAuthSession';
import { AiAgentService } from '../ee/services/AiAgentService/AiAgentService';
import Logger from '../logging/logger';

export const aiAgentMcpOAuthCallbackRouter: Router = express.Router();

const getAiAgentService = (req: express.Request): AiAgentService =>
    req.services.getAiAgentService<AiAgentService>();

const getAuthenticatedSessionUser = (
    req: express.Request,
): SessionUser | null => {
    const { account } = req;
    if (
        !account ||
        account.authentication.type !== 'session' ||
        !account.isRegisteredUser()
    ) {
        return null;
    }

    assertRegisteredAccount(account);
    if (!account.user.isActive) {
        return null;
    }

    return toSessionUser(account);
};

const handleOAuthAuthorize = async (
    req: express.Request,
    res: express.Response,
) => {
    const failureRedirect = new URL(
        '/auth/popup/failure',
        lightdashConfig.siteUrl,
    ).toString();
    const { projectUuid, mcpServerUuid } = req.query;

    if (
        typeof projectUuid !== 'string' ||
        typeof mcpServerUuid !== 'string' ||
        !isValidUuid(projectUuid) ||
        !isValidUuid(mcpServerUuid)
    ) {
        res.redirect(302, failureRedirect);
        return;
    }

    if (lightdashConfig.mode === LightdashMode.DEMO) {
        res.redirect(302, failureRedirect);
        return;
    }

    const sessionUser = getAuthenticatedSessionUser(req);
    if (!sessionUser) {
        const authorizePath = `/api/v1/aiAgents/mcp/oauth/authorize?projectUuid=${encodeURIComponent(projectUuid)}&mcpServerUuid=${encodeURIComponent(mcpServerUuid)}`;
        res.redirect(
            302,
            `/login?redirect=${encodeURIComponent(authorizePath)}`,
        );
        return;
    }

    try {
        const authorizationUrl = await startSessionBoundMcpOAuth(
            req.session,
            (options) =>
                getAiAgentService(req).startMcpOAuthConnection(
                    sessionUser,
                    projectUuid,
                    mcpServerUuid,
                    { credentialScope: 'user' },
                    options,
                ),
        );
        res.redirect(302, authorizationUrl);
    } catch (error) {
        Logger.error(`[AiAgent][MCP] OAuth authorize start failed`, error);
        res.redirect(302, failureRedirect);
    }
};

const handleOAuthCallback = async (
    req: express.Request,
    res: express.Response,
) => {
    const { code, state } = req.query;
    const successRedirect = new URL(
        '/auth/popup/success',
        lightdashConfig.siteUrl,
    ).toString();
    const failureRedirect = new URL(
        '/auth/popup/failure',
        lightdashConfig.siteUrl,
    ).toString();

    try {
        const callbackUser = getAuthenticatedSessionUser(req);
        const stateValue = typeof state === 'string' ? state : undefined;
        const sessionNonce = consumeMcpOAuthSessionNonce(
            req.session,
            stateValue,
        );
        if (sessionNonce !== null) {
            await saveExpressSession(req.session);
        }

        await getAiAgentService(req).completeMcpOAuthConnection({
            code: typeof code === 'string' ? code : undefined,
            state: stateValue,
            callbackUser,
            sessionNonce,
        });
        res.redirect(302, successRedirect);
    } catch (error) {
        Logger.error(`[AiAgent][MCP] OAuth callback failed`, error);
        res.redirect(302, failureRedirect);
    }
};

aiAgentMcpOAuthCallbackRouter.get('/aiAgents/mcp/oauth/authorize', (req, res) =>
    handleOAuthAuthorize(req, res),
);

aiAgentMcpOAuthCallbackRouter.get('/aiAgents/mcp/oauth/callback', (req, res) =>
    handleOAuthCallback(req, res),
);
