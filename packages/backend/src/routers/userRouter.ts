import express, { type Router } from 'express';
import { continueSessionAtVersion } from '../auth/continueSession';
import {
    isAuthenticated,
    sameOriginOnly,
    unauthorisedInDemo,
    unauthorisedWhileImpersonating,
} from '../controllers/authentication';
import { createOpenIdLinkIntent } from '../controllers/authentication/openIdLinkIntent';
import Logger from '../logging/logger';
import { getRequestClientAddress } from '../utils/requestClientAddress';

export const userRouter: Router = express.Router();

userRouter.patch(
    '/me',
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        req.services
            .getUserService()
            .updateUser(
                req.user!,
                req.body,
                {
                    ip: getRequestClientAddress(req),
                    userAgent: req.get('user-agent'),
                },
                {
                    sessionId: req.sessionID,
                    // An email change ends every session. The email is
                    // already saved, so a failure to keep this one must not
                    // hide that.
                    onSessionEnded: (sessionVersion) =>
                        continueSessionAtVersion(req, sessionVersion).catch(
                            (error) => {
                                Logger.error(
                                    'Failed to keep the session after an email change',
                                    { error },
                                );
                            },
                        ),
                },
            )
            .then((user) => {
                res.json({
                    status: 'ok',
                    results: user,
                });
            })
            .catch(next);
    },
);

userRouter.get('/password', isAuthenticated, async (req, res, next) =>
    req.services
        .getUserService()
        .hasPassword(req.user!)
        .then((hasPassword: boolean) => {
            res.json({
                status: 'ok',
                results: hasPassword,
            });
        })
        .catch(next),
);

userRouter.post(
    '/password',
    sameOriginOnly,
    isAuthenticated,
    unauthorisedInDemo,
    unauthorisedWhileImpersonating,
    async (req, res, next) =>
        req.services
            .getUserService()
            .updatePassword(req.user!, req.body, {
                ip: getRequestClientAddress(req),
                userAgent: req.get('user-agent'),
            })
            .then(() => {
                req.logout((err) => {
                    if (err) {
                        return next(err);
                    }
                    return req.session.save((err2) => {
                        if (err2) {
                            next(err2);
                        } else {
                            res.json({
                                status: 'ok',
                            });
                        }
                    });
                });
            })
            .catch(next),
);

userRouter.post('/password/reset', unauthorisedInDemo, async (req, res, next) =>
    req.services
        .getUserService()
        .resetPassword(req.body, {
            ip: getRequestClientAddress(req),
            userAgent: req.get('user-agent'),
        })
        .then(() => {
            res.json({
                status: 'ok',
            });
        })
        .catch(next),
);

userRouter.get('/identities', isAuthenticated, async (req, res, next) => {
    const identities = await req.services
        .getUserService()
        .getLinkedIdentities(req.user!);
    res.json({
        status: 'ok',
        results: identities,
    });
});

userRouter.post(
    '/identities/link-intent',
    isAuthenticated,
    unauthorisedInDemo,
    unauthorisedWhileImpersonating,
    createOpenIdLinkIntent,
);

userRouter.delete(
    '/identity',
    isAuthenticated,
    unauthorisedInDemo,
    unauthorisedWhileImpersonating,
    async (req, res, next) => {
        req.services
            .getUserService()
            .deleteLinkedIdentity(req.user!, req.body)
            .then(() => {
                res.json({
                    status: 'ok',
                });
            })
            .catch(next);
    },
);

userRouter.patch(
    '/me/complete',
    isAuthenticated,
    unauthorisedInDemo,
    async (req, res, next) => {
        req.services
            .getUserService()
            .completeUserSetup(req.user!, req.body)
            .then((results) => {
                res.json({
                    status: 'ok',
                    results,
                });
            })
            .catch(next);
    },
);
