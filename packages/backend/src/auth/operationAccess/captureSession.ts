import {
    Account,
    assertUnreachable,
    FeatureFlags,
    ForbiddenError,
    ServiceAcctAccount,
    SessionAccount,
    SessionUser,
} from '@lightdash/common';
import { type Request, type RequestHandler } from 'express';
import type { SessionData } from 'express-session';
import { type FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { fromServiceAccount, fromSession } from '../account/account';
import {
    ACCESS_LIMIT_REFUSAL,
    AccessLimitPolicy,
    AccessRefusal,
    Enforcement,
    limitAbility,
    logAccessRefusal,
} from './accessLimit';
import { getRouteTemplate } from './routeOperation';

type CaptureSessionMark = {
    actor:
        | { type: 'user' }
        | { type: 'service-account'; serviceAccountUuid: string };
};

/** Read from the fields the headless browser login stores. */
const parseCaptureSessionMark = (
    session: Partial<SessionData> | undefined,
): CaptureSessionMark | null => {
    if (typeof session?.captureExpiresAt !== 'number') return null;
    const serviceAccount = session.headlessServiceAccount;
    return {
        actor: serviceAccount
            ? {
                  type: 'service-account',
                  serviceAccountUuid: serviceAccount.serviceAccountUuid,
              }
            : { type: 'user' },
    };
};

const assertCaptureActor = (
    account: Account,
    mark: CaptureSessionMark,
): SessionAccount | ServiceAcctAccount => {
    switch (mark.actor.type) {
        case 'user':
            if (account.authentication.type === 'session')
                return account as SessionAccount;
            break;
        case 'service-account':
            if (
                account.authentication.type === 'service-account' &&
                account.authentication.serviceAccountUuid ===
                    mark.actor.serviceAccountUuid
            )
                return account as ServiceAcctAccount;
            break;
        default:
            return assertUnreachable(mark.actor, 'Unknown capture actor');
    }
    throw new ForbiddenError(ACCESS_LIMIT_REFUSAL);
};

/** Narrows a capture session's account and user to read access. */
export const limitCaptureSession = (
    user: SessionUser,
    account: SessionAccount | ServiceAcctAccount,
    policy: AccessLimitPolicy,
): { user: SessionUser; account: SessionAccount | ServiceAcctAccount } => {
    const ability = limitAbility(user.ability, {
        ...policy,
        credential: 'capture',
        user: {
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid ?? null,
        },
    });
    const limitedUser = { ...user, ability, abilityRules: ability.rules };
    const { source } = account.authentication;
    const limitedAccount =
        account.authentication.type === 'service-account'
            ? fromServiceAccount(limitedUser, source)
            : fromSession(limitedUser, source);
    limitedAccount.requestContext = account.requestContext;
    return { user: limitedUser, account: limitedAccount };
};

type CaptureRequest = {
    classified: boolean;
    parked: { user: SessionUser; account: Account } | null;
};

const captureRequests = new WeakMap<Request, CaptureRequest>();

/** Token-auth middlewares call this first: only classified routes see a capture session's principal. */
export const restoreCaptureSession = (req: Request): void => {
    const capture = captureRequests.get(req);
    if (!capture) return;
    capture.classified = true;
    if (capture.parked === null) return;
    req.user = capture.parked.user;
    req.account = capture.parked.account;
    capture.parked = null;
};

// Express resets baseUrl when an error leaves a router, so keep the template from when the route matched.
const trackRouteTemplate = (req: Request): (() => string | null) => {
    let route: unknown = req.route;
    let template: string | null = null;
    Object.defineProperty(req, 'route', {
        configurable: true,
        enumerable: true,
        get: () => route,
        set: (value: { path?: unknown } | undefined) => {
            route = value;
            template = getRouteTemplate(req.baseUrl, value);
        },
    });
    return () => template;
};

const resolveEnforcement = async (
    featureFlagModel: Pick<FeatureFlagModel, 'get'>,
    organizationUuid: string | undefined,
): Promise<Enforcement> => {
    if (!organizationUuid) return 'enforce';
    const { enabled } = await featureFlagModel.get({
        user: { organizationUuid },
        featureFlagId: FeatureFlags.CaptureAccessLimitLogOnly,
    });
    return enabled ? 'log' : 'enforce';
};

/** Limits a capture session to read access; under enforce, routes outside the
 * token-auth middlewares see it as anonymous. */
export const createCaptureSessionMiddleware = ({
    featureFlagModel,
}: {
    featureFlagModel: Pick<FeatureFlagModel, 'get'>;
}): RequestHandler =>
    async function captureSessionAccess(req, res, next) {
        const mark = parseCaptureSessionMark(req.session);
        if (mark === null || !req.account) {
            next();
            return;
        }
        try {
            const account = assertCaptureActor(req.account, mark);
            if (!req.user) throw new ForbiddenError(ACCESS_LIMIT_REFUSAL);
            const mode = await resolveEnforcement(
                featureFlagModel,
                account.organization.organizationUuid,
            );
            // Read now: Express resets baseUrl once the request leaves a router
            const isApiPath = `${req.baseUrl}${req.path}`.startsWith('/api/');
            const routeTemplate = trackRouteTemplate(req);
            // Reads probe write rights, so under enforce only a forbidden request logs its refusals;
            // public routes succeed anonymously, so only failed unclassified requests log
            const refusals: AccessRefusal[] = [];
            const limited = limitCaptureSession(req.user, account, {
                mode,
                getRequest: () => ({
                    method: req.method,
                    routeTemplate: routeTemplate(),
                }),
                report:
                    mode === 'enforce'
                        ? (refusal) => refusals.push(refusal)
                        : logAccessRefusal,
            });
            const capture: CaptureRequest = {
                classified: false,
                parked: mode === 'enforce' ? limited : null,
            };
            captureRequests.set(req, capture);
            req.user = mode === 'enforce' ? undefined : limited.user;
            req.account = mode === 'enforce' ? undefined : limited.account;
            res.on('finish', () => {
                const failed = res.statusCode >= 400;
                if (res.statusCode === 403)
                    refusals.forEach((refusal) =>
                        logAccessRefusal(refusal, res.statusCode),
                    );
                if (
                    (mode === 'enforce' && !failed) ||
                    capture.classified ||
                    routeTemplate() === null ||
                    !isApiPath
                )
                    return;
                logAccessRefusal(
                    {
                        credential: 'capture',
                        mode,
                        userUuid: limited.user.userUuid,
                        organizationUuid: limited.user.organizationUuid ?? null,
                        method: req.method,
                        routeTemplate: routeTemplate(),
                        toolName: null,
                        action: 'request',
                        subjectType: 'UnclassifiedRoute',
                    },
                    res.statusCode,
                );
            });
            next();
        } catch (error) {
            next(error);
        }
    };
