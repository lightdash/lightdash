/// <reference path="../../../@types/passport-openidconnect.d.ts" />
/// <reference path="../../../@types/express-session.d.ts" />
import {
    AuthorizationError,
    PersonalAccessTokensDisabledError,
} from '@lightdash/common';
import { HeaderAPIKeyStrategy } from 'passport-headerapikey';
import type { UserService } from '../../../services/UserService';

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
                              ip: req.ip,
                              userAgent: req.get('user-agent'),
                          }
                        : undefined,
                );
                return done(null, user);
            } catch (error) {
                // Keep the specific refusal so the caller learns what to do instead.
                if (error instanceof PersonalAccessTokensDisabledError) {
                    return done(error);
                }
                return done(
                    new AuthorizationError(
                        'Personal access token is not recognised',
                    ),
                );
            }
        },
    );
