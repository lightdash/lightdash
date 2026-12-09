import {
    AuthorizationError,
    getErrorMessage,
    ScimError,
    ServiceAccountScope,
} from '@lightdash/common';
import { RequestHandler, type Request } from 'express';
import { fromServiceAccount } from '../../auth/account/account';
import { requestContextFromExpress } from '../../auth/account/requestContext';
import { buildAccountExistsWarning } from '../../auth/account/warnAccountExists';
import {
    createAuditLogEvent,
    createUnknownAuthActor,
} from '../../logging/auditLog';
import Logger from '../../logging/logger';
import { logAuditEvent } from '../../logging/winston';
import { getRequestClientAddress } from '../../utils/requestClientAddress';
import {
    isScimEnabled,
    SCIM_NOT_ENABLED_MESSAGE,
} from '../scim/scimFeatureFlag';
import { ServiceAccountService } from '../services/ServiceAccountService/ServiceAccountService';

const logServiceAccountAuthFailure = (
    req: Pick<Request, 'socket' | 'get'>,
    reason: string,
): void => {
    try {
        logAuditEvent(
            createAuditLogEvent(
                createUnknownAuthActor(),
                'login',
                { type: 'ServiceAccount', organizationUuid: 'unknown' },
                {
                    ip: getRequestClientAddress(req),
                    userAgent: req.get('user-agent'),
                },
                'denied',
                reason,
            ),
        );
    } catch (err) {
        Logger.warn('Failed to log service account auth audit event', {
            error: err instanceof Error ? err.message : String(err),
        });
    }
};

// Middleware to extract SCIM user details
export const isScimAuthenticated: RequestHandler = async (req, res, next) => {
    // Check for SCIM headers or payload (assuming SCIM details are in the headers for this example)
    const scimToken = req.headers.authorization;
    try {
        // throw if no SCIM token is found
        if (
            !scimToken ||
            typeof scimToken !== 'string' ||
            scimToken.length === 0
        ) {
            throw new Error('No SCIM token provided');
        }
        // split the token into an array
        const tokenParts = scimToken.split(' ');
        if (tokenParts.length !== 2) {
            throw new Error(
                'Invalid SCIM token. Token should be in the format "Bearer <token>"',
            );
        }
        // extract the token from the array
        const token = tokenParts[1];
        // Check if the token is valid
        if (!token) {
            throw new Error('No SCIM token provided');
        }
        // Attach SCIM serviceAccount to request
        const authentication = await req.services
            .getServiceAccountService<ServiceAccountService>()
            .authenticateScim(token, {
                method: req.method,
                path: req.path,
                routePath: req.route.path,
            });
        if (!authentication) {
            throw new Error('Invalid SCIM token. Authentication failed.');
        }
        if (authentication.result === 'expired') {
            // Attribute the failure in the SCIM request log before rejecting
            req.scimLogAttribution = {
                organizationUuid:
                    authentication.serviceAccount.organizationUuid,
                serviceAccountUuid: authentication.serviceAccount.uuid,
            };
            throw new Error('SCIM token has expired. Authentication failed.');
        }
        const { serviceAccount } = authentication;
        if (
            !(await isScimEnabled(
                req.services.getFeatureFlagService(),
                serviceAccount.organizationUuid,
            ))
        ) {
            req.scimLogAttribution = {
                organizationUuid: serviceAccount.organizationUuid,
                serviceAccountUuid: serviceAccount.uuid,
            };
            throw new ScimError({
                detail: SCIM_NOT_ENABLED_MESSAGE,
                status: 403,
            });
        }
        req.serviceAccount = serviceAccount;

        // Load the SA's dedicated `users` row. Abilities are derived from the
        // SA's scopes via `applyServiceAccountAbilities` inside
        // `UserModel.generateUserAbilityBuilder`, which detects internal users
        // and bypasses the role/project ability builder.
        const sessionUser = await req.services
            .getUserService()
            .getSessionUserForServiceAccount(serviceAccount);

        req.user = {
            ...sessionUser,
            serviceAccount: {
                uuid: serviceAccount.uuid,
                description: serviceAccount.description,
            },
        };

        if (req?.account?.isAuthenticated()) {
            Logger.warn(
                buildAccountExistsWarning('ServiceAccount'),
                req.account?.authentication?.type,
            );
        }
        req.account = fromServiceAccount(req.user, token);
        const requestContext = requestContextFromExpress(req);
        req.account.requestContext = requestContext;
        req.user.requestContext = requestContext;

        next();
    } catch (error) {
        next(
            error instanceof ScimError
                ? error
                : new ScimError({
                      detail: getErrorMessage(error),
                      status: 401,
                  }),
        );
    }
};

// Middleware to extract service account and check scopes
export const authenticateServiceAccount: RequestHandler = async (
    req,
    res,
    next,
) => {
    // Check for service account headers or payload (assuming service account details are in the headers for this example)
    const token = req.headers.authorization;
    try {
        // throw if no service account token is found
        if (!token || typeof token !== 'string' || token.length === 0) {
            next();
            return;
        }
        // split the token into an array
        const tokenParts = token.split(' ');

        // If it is not a specific Bearer token, we do next, without throwing an error
        // This could be an ApiKey token, or already authenticated user
        if (tokenParts.length !== 2 || tokenParts[0] !== 'Bearer') {
            // We will execute the next middleware
            next();
            return;
        }

        // extract the token from the array
        const ServiceAccountToken = tokenParts[1];
        // Check if the token is valid
        if (!ServiceAccountToken) {
            logServiceAccountAuthFailure(
                req,
                'No service account token provided',
            );
            throw new AuthorizationError('No service account token provided');
        }
        // Attach service account serviceAccount to request
        const serviceAccount = await req.services
            .getServiceAccountService<ServiceAccountService>()
            .authenticateServiceAccount(ServiceAccountToken);

        if (!serviceAccount) {
            logServiceAccountAuthFailure(
                req,
                'Invalid service account token. Authentication failed.',
            );
            throw new AuthorizationError(
                'Invalid service account token. Authentication failed.',
            );
        }

        // SCIM-only tokens are only valid for `/scim/v2/*` endpoints, which
        // use `isScimAuthenticated`. Reject them here so they can't reach the
        // regular API surface.
        const isScimOnly =
            serviceAccount.scopes.length === 1 &&
            serviceAccount.scopes[0] === ServiceAccountScope.SCIM_MANAGE;
        if (isScimOnly) {
            logServiceAccountAuthFailure(
                req,
                'SCIM-only token used outside /scim/* endpoints',
            );
            throw new AuthorizationError(
                'Invalid service account token. Authentication failed.',
            );
        }

        req.serviceAccount = serviceAccount;

        // Load the SA's dedicated `users` row. Abilities are derived from the
        // SA's scopes via `applyServiceAccountAbilities` inside
        // `UserModel.generateUserAbilityBuilder`, which detects internal users
        // and bypasses the role/project ability builder.
        const sessionUser = await req.services
            .getUserService()
            .getSessionUserForServiceAccount(serviceAccount);

        req.user = {
            ...sessionUser,
            serviceAccount: {
                uuid: serviceAccount.uuid,
                description: serviceAccount.description,
            },
        };

        if (req?.account?.isAuthenticated()) {
            Logger.warn(
                buildAccountExistsWarning('ServiceAccount'),
                req.account?.authentication?.type,
            );
        }
        req.account = fromServiceAccount(req.user!, token);
        const requestContext = requestContextFromExpress(req);
        req.account.requestContext = requestContext;
        req.user.requestContext = requestContext;

        next();
    } catch (error) {
        const message = getErrorMessage(error);
        // Avoid double-logging: the explicit-throw branches above already
        // emit a denied audit event with a more specific reason.

        if (!(error instanceof AuthorizationError)) {
            logServiceAccountAuthFailure(req, message);
        }

        next(new AuthorizationError(message));
    }
};
