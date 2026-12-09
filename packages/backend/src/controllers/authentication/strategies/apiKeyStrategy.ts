/// <reference path="../../../@types/passport-openidconnect.d.ts" />
/// <reference path="../../../@types/express-session.d.ts" />
import { AuthorizationError } from '@lightdash/common';
import { HeaderAPIKeyStrategy } from 'passport-headerapikey';
import type { UserService } from '../../../services/UserService';
import { getRequestClientAddress } from '../../../utils/requestClientAddress';

export const apiKeyPassportStrategy = ({
    userService,
}: {
    userService: UserService;
}) =>
    new HeaderAPIKeyStrategy(
        { header: 'Authorization', prefix: 'ApiKey ' },
        true,
        async (token, done, req) => {
            try {
                const user = await userService.loginWithPersonalAccessToken(
                    token,
                    req
                        ? {
                              ip: getRequestClientAddress(req),
                              userAgent: req.get('user-agent'),
                          }
                        : undefined,
                );
                return done(null, user);
            } catch {
                return done(
                    new AuthorizationError(
                        'Personal access token is not recognised',
                    ),
                );
            }
        },
    );
