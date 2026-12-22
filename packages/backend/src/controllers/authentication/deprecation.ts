import {
    assertUnreachable,
    getRequestMethod,
    LightdashCliVersionHeader,
    LightdashRequestMethodHeader,
    LightdashSdkVersionHeader,
    RequestMethod,
    type Account,
} from '@lightdash/common';
import { type Request, type RequestHandler } from 'express';
import { validate as isUuid } from 'uuid';
import { getRouteTemplate } from '../../auth/operationAccess/routeOperation';
import Logger from '../../logging/logger';
import {
    recordDeprecatedRouteCall,
    type DeprecatedRouteCall,
} from '../../models/DeprecatedRouteUsageModel/deprecatedRouteUsageRecorder';

const SUNSET_MONTHS_FROM_DEPRECATION = 3;
const ERROR_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
// The caller was refused or the resource is not theirs, so there is no usage to attribute.
const UNRECORDED_STATUS_CODES = [401, 403, 404];
const CLIENT_VERSION_PATTERN = /^\d+\.\d+\.\d+[\w.+-]*$/;
const MAX_CLIENT_VERSION_LENGTH = 32;
const MAX_USER_AGENT_LENGTH = 200;

export const getDefaultSunsetDate = (deprecatedOn: Date): Date => {
    const sunset = new Date(deprecatedOn);
    sunset.setUTCMonth(sunset.getUTCMonth() + SUNSET_MONTHS_FROM_DEPRECATION);
    return sunset;
};

export const shouldEscalateToError = (removeOn: Date, now: Date): boolean =>
    removeOn.getTime() - now.getTime() <= ERROR_WINDOW_MS;

type DeprecatedRouteOptions = {
    removeOn?: Date;
    suffixMessage?: string;
};

type DeprecatedRoute = {
    deprecatedOn: Date;
    removeOn: Date;
    replacementHint: string | null;
};

type CallerCredential = Pick<
    DeprecatedRouteCall,
    | 'userUuid'
    | 'personalAccessTokenUuid'
    | 'serviceAccountUuid'
    | 'oauthClientId'
    | 'credentialLabel'
>;

const getCallerCredential = (account: Account): CallerCredential => {
    const { authentication } = account;
    const noCredential: CallerCredential = {
        userUuid: null,
        personalAccessTokenUuid: null,
        serviceAccountUuid: null,
        oauthClientId: null,
        credentialLabel: null,
    };
    const userUuid =
        account.user.type === 'registered' ? account.user.userUuid : null;
    switch (authentication.type) {
        case 'session':
            return { ...noCredential, userUuid };
        case 'pat':
            return {
                ...noCredential,
                userUuid,
                personalAccessTokenUuid: authentication.reference?.uuid ?? null,
                credentialLabel: authentication.description ?? null,
            };
        case 'service-account':
            // The user of a service account is its own internal row, not a person.
            return {
                ...noCredential,
                serviceAccountUuid: authentication.serviceAccountUuid,
                credentialLabel:
                    authentication.serviceAccountDescription || null,
            };
        case 'oauth':
            return {
                ...noCredential,
                userUuid,
                oauthClientId: authentication.clientId,
            };
        case 'jwt':
            // Embed viewers are the customer's own end users: never stored.
            return noCredential;
        default:
            return assertUnreachable(
                authentication,
                'Unknown authentication type',
            );
    }
};

const getClientVersion = (
    req: Request,
    requestMethod: RequestMethod,
): string | null => {
    const header =
        requestMethod === RequestMethod.SDK
            ? LightdashSdkVersionHeader
            : LightdashCliVersionHeader;
    const version = req.header(header);
    return version !== undefined &&
        version.length <= MAX_CLIENT_VERSION_LENGTH &&
        CLIENT_VERSION_PATTERN.test(version)
        ? version
        : null;
};

/** Who called a deprecated route, or null when the call has no organization to attribute it to. */
export const getDeprecatedRouteCall = (
    req: Request,
    route: DeprecatedRoute,
): DeprecatedRouteCall | null => {
    const { account } = req;
    const organizationUuid = account?.organization.organizationUuid;
    const routePattern = getRouteTemplate(req.baseUrl, req.route);
    if (!account || !organizationUuid || !routePattern) return null;

    const projectUuid = req.params.projectUuid ?? req.project?.projectUuid;
    const requestMethod = getRequestMethod(
        req.header(LightdashRequestMethodHeader),
    );
    const userAgent = account.requestContext?.userAgent;
    return {
        organizationUuid,
        method: req.method,
        routePattern,
        projectUuid: projectUuid && isUuid(projectUuid) ? projectUuid : null,
        authType: account.authentication.type,
        ...getCallerCredential(account),
        requestMethod,
        clientVersion: getClientVersion(req, requestMethod),
        userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
        ...route,
    };
};

/**
 * Handles a deprecated API route: sets deprecation response headers, logs
 * every call and counts it for the organization that made it. Logs escalate
 * from warn to error once the removal date is within two weeks or has passed.
 * @param deprecatedOn - The date the endpoint was deprecated
 * @param options.removeOn - Removal date (defaults to deprecatedOn + 3 months)
 * @param options.suffixMessage - Replacement hint appended to logs and headers
 */
export const getDeprecatedRouteMiddleware = (
    deprecatedOn: Date,
    options?: DeprecatedRouteOptions,
): RequestHandler => {
    const removeOn = options?.removeOn ?? getDefaultSunsetDate(deprecatedOn);
    const suffix = options?.suffixMessage ? ` ${options.suffixMessage}` : '';
    const route: DeprecatedRoute = {
        deprecatedOn,
        removeOn,
        replacementHint: options?.suffixMessage ?? null,
    };

    return (req, res, next) => {
        res.setHeader('Deprecation', deprecatedOn.toUTCString());
        res.setHeader('Sunset', removeOn.toUTCString());
        res.setHeader(
            'Warning',
            `299 - "This API endpoint is deprecated and will be removed after ${removeOn.toUTCString()}.${suffix}"`,
        );

        const message = `Deprecated endpoint called.${suffix}`;
        const context = {
            route: `${req.method} ${req.path}`,
            deprecatedOn: deprecatedOn.toISOString(),
            removeOn: removeOn.toISOString(),
        };
        if (shouldEscalateToError(removeOn, new Date())) {
            Logger.error(message, context);
        } else {
            Logger.warn(message, context);
        }

        res.once('finish', () => {
            try {
                if (UNRECORDED_STATUS_CODES.includes(res.statusCode)) return;
                const call = getDeprecatedRouteCall(req, route);
                if (call) recordDeprecatedRouteCall(call, new Date());
            } catch (error) {
                Logger.warn('Failed to record deprecated route usage', error);
            }
        });

        next();
    };
};

export const deprecatedResultsRoute: RequestHandler =
    getDeprecatedRouteMiddleware(new Date('2025-03-20'), {
        removeOn: new Date('2027-01-15'),
        suffixMessage: `Please use 'POST /api/v2/projects/{projectUuid}/query' in conjunction with 'GET /api/v2/projects/{projectUuid}/query/{queryUuid}' instead.`,
    });
