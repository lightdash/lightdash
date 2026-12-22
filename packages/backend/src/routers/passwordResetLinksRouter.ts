import express, { type Router } from 'express';
import { unauthorisedInDemo } from '../controllers/authentication';
import { getRequestClientAddress } from '../utils/requestClientAddress';

export const passwordResetLinksRouter: Router = express.Router();

passwordResetLinksRouter.get(
    '/:code',
    unauthorisedInDemo,
    async (req, res, next) =>
        req.services
            .getUserService()
            .verifyPasswordResetLink(req.params.code)
            .then(() => {
                res.json({
                    status: 'ok',
                });
            })
            .catch(next),
);

passwordResetLinksRouter.post('/', unauthorisedInDemo, async (req, res, next) =>
    req.services
        .getUserService()
        .recoverPassword(req.body, {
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
