/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
// This rule is failing in CI but passes locally
import {
    EMBED_DASHBOARD_HEADER_NAME,
    JWT_HEADER_NAME,
    NotFoundError,
} from '@lightdash/common';
import { NextFunction, Request, Response } from 'express';
import { fromJwt } from '../../auth/account';
import { requestContextFromExpress } from '../../auth/account/requestContext';
import { buildAccountExistsWarning } from '../../auth/account/warnAccountExists';
import { decodeLightdashJwt } from '../../auth/lightdashJwt';
import { EmbedService } from '../../ee/services/EmbedService/EmbedService';
import {
    createAuditLogEvent,
    createUnknownAuthActor,
} from '../../logging/auditLog';
import Logger from '../../logging/logger';
import { logAuditEvent } from '../../logging/winston';
import { getRequestClientAddress } from '../../utils/requestClientAddress';

/**
 * We don't have the parsed routes yet, so we get the path params in a
 * cheap and dirty way. Long-term, we'll use org-level JWTs rather than project-level.
 */
const getSingleQueryValue = (value: unknown): string | undefined => {
    if (typeof value === 'string') {
        return value;
    }

    if (
        Array.isArray(value) &&
        value.length === 1 &&
        typeof value[0] === 'string'
    ) {
        return value[0];
    }

    return undefined;
};

const getPathProjectUuid = (path: string): string | undefined => {
    const pathParts = path.split('/');
    const projectParams = ['embed', 'projects'];
    const projectUuidIndex =
        pathParts.findIndex((part) => projectParams.includes(part)) + 1;

    if (projectUuidIndex < 1 || !pathParts[projectUuidIndex]) {
        return undefined;
    }

    return pathParts[projectUuidIndex];
};

const parseProjectUuid = (req: Pick<Request, 'query' | 'path'>) =>
    getPathProjectUuid(req.path) ??
    getSingleQueryValue(req.query.projectUuid) ??
    getSingleQueryValue(req.query.projectUuids);

// This is the only embed endpoint that requires a user to be authenticated.
// All other embed endpoints run off of the JWT.
const isEmbedRequiringUser = (path: string) => path.includes('get-embed-url');

/**
 * Middleware to authenticate embed tokens
 * If an embed token is provided, it will be decoded and attached to the request
 * If no embed token is provided, it will call next() to let regular auth middleware handle it
 * We add to `req.user` as well as `req.account`
 */
export async function jwtAuthMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
): Promise<void> {
    try {
        // There are some situations where we'll already have a user and need to still create a
        // JWT account. One example is when an admin is previewing an embed URL.
        if (req.account?.isAuthenticated()) {
            Logger.warn(
                buildAccountExistsWarning('JWT Middleware'),
                req.account?.authentication?.type,
            );
            next();
            return;
        }

        if (isEmbedRequiringUser(req.path) && req.isAuthenticated()) {
            next();
            return;
        }

        // Extract project UUID from URL path since middleware is applied to /api/v1/embed path
        // The path will be like /api/v1/embed/{projectUuid}/dashboard
        // TODO: This is a hack to get the project UUID because JWT secrets are bound to the project rather than the organization.
        //       https://github.com/lightdash/lightdash/issues/15661
        const projectUuid = parseProjectUuid(req);

        if (!projectUuid) {
            next();
            return;
        }
        req.project = { projectUuid };

        const embedToken = req.headers[JWT_HEADER_NAME];
        if (typeof embedToken !== 'string') {
            next();
            return;
        }

        const embedService = req.services?.getEmbedService() as EmbedService;
        if (!embedService) {
            Logger.error('Services are not initialized for embed token');
            next();
            return;
        }

        const requestedDashboardUuid = req.headers[EMBED_DASHBOARD_HEADER_NAME];

        // Get embed configuration from database
        req.account = await embedService.getAccountFromJwt(
            projectUuid,
            embedToken,
            typeof requestedDashboardUuid === 'string'
                ? { dashboardUuid: requestedDashboardUuid }
                : undefined,
        );
        req.account.requestContext = requestContextFromExpress(req);
        if (req.account.embedWriteUser) {
            req.account.embedWriteUser.requestContext =
                req.account.requestContext;
        }

        // Not the greatest, but passport expects this to return a typeguard: this is AuthenticatedRequest.
        // AuthenticatedRequest is not defined and TS won't let us use `this` in a typeguard outside of a class.
        // @ts-expect-error - Passport type here is overly restrictive and doesn't allow overriding.
        req.isAuthenticated = function isAuthenticated() {
            return this.account?.isAuthenticated() || false;
        };

        next();
    } catch (error) {
        try {
            logAuditEvent(
                createAuditLogEvent(
                    createUnknownAuthActor(),
                    'login',
                    {
                        type: 'EmbedJwt',
                        organizationUuid: 'unknown',
                        projectUuid: req.project?.projectUuid,
                    },
                    {
                        ip: getRequestClientAddress(req),
                        userAgent: req.get('user-agent'),
                    },
                    'denied',
                    error instanceof Error
                        ? error.message
                        : 'JWT authentication failed',
                ),
            );
        } catch (auditErr) {
            Logger.warn('Failed to log JWT auth audit event', {
                error:
                    auditErr instanceof Error
                        ? auditErr.message
                        : String(auditErr),
            });
        }
        next(error);
    }
}
