/// <reference path="../../../@types/passport-openidconnect.d.ts" />
/// <reference path="../../../@types/express-session.d.ts" />
import {
    ArgumentsOf,
    GenericOidcSsoConfig,
    LightdashError,
    OpenIdIdentityIssuerType,
    OpenIdUser,
    OrganizationSsoProvider,
} from '@lightdash/common';
import {
    Issuer,
    Strategy as OpenIdClientStrategy,
    StrategyVerifyCallback,
} from 'openid-client';
import type { Profile as PassportProfile } from 'passport';
import { VerifyFunctionWithRequest } from 'passport-openidconnect';
import { URL } from 'url';
import { buildJwtKeySet } from '../../../config/jwtKeySet';
import { lightdashConfig } from '../../../config/lightdashConfig';
import Logger from '../../../logging/logger';
import { getRequestClientAddress } from '../../../utils/requestClientAddress';
import { consumeOpenIdLinkIntent } from '../openIdLinkIntent';

export const isGenericOidcPassportStrategyAvailableToUse =
    lightdashConfig.auth.oidc.clientId &&
    lightdashConfig.auth.oidc.metadataDocumentEndpoint;

const createOpenIdUserFromProfile = (
    profile: PassportProfile & {
        email_verified?: boolean;
        _json?: {
            email_verified?: boolean;
            given_name?: string;
            family_name?: string;
            [key: string]: unknown;
        };
    },
    issuer: string,
    issuerType: OpenIdIdentityIssuerType,
    done: ArgumentsOf<VerifyFunctionWithRequest>['3'],
) => {
    const email = profile.emails?.[0]?.value || profile.email;
    const subject = profile.id || profile.sub;
    const emailVerified =
        profile.email_verified ?? profile._json?.email_verified;

    if (!email) {
        Logger.error(
            `Authentication failed: missing email in OpenID profile. ${JSON.stringify(
                profile,
            )}`,
        );
        return done(null, false, {
            message: 'Authentication failed: missing email in OpenID profile.',
        });
    }

    if (emailVerified === false) {
        Logger.error(
            `Authentication failed: email is not verified in OpenID profile. ${JSON.stringify(
                profile,
            )}`,
        );
        return done(null, false, {
            message:
                'Authentication failed: email is not verified in OpenID profile.',
        });
    }

    if (!subject) {
        Logger.error(
            `Authentication failed: missing subject (user ID) in OpenID profile. ${JSON.stringify(
                profile,
            )}`,
        );
        return done(null, false, {
            message:
                'Authentication failed: missing subject (user ID) in OpenID profile.',
        });
    }

    const displayName = profile.displayName || '';
    const [fallbackFirstName, fallbackLastName] = displayName.split(' ');
    const firstName =
        profile.name?.givenName ||
        profile._json?.given_name ||
        profile.given_name ||
        fallbackFirstName;
    const lastName =
        profile.name?.familyName ||
        profile._json?.family_name ||
        profile.family_name ||
        fallbackLastName;

    const openIdUser: OpenIdUser = {
        openId: {
            issuer: issuer || '',
            email,
            subject,
            firstName,
            lastName,
            issuerType: issuerType || '',
        },
    };

    return openIdUser;
};

/**
 * Identifies the per-org SSO method whose strategy authenticated a request, so
 * the callback can confirm the IdP-asserted email domain is one that method is
 * actually allowed to route. Absent for env-based single-tenant strategies,
 * which are trusted instance-wide and carry no per-org whitelist.
 */
export type PerOrgSsoContext = {
    organizationUuid: string;
    provider: OrganizationSsoProvider;
};

export const genericOidcHandler =
    (
        issuerType: OpenIdUser['openId']['issuerType'],
        issuerOverride?: string,
        perOrgSso?: PerOrgSsoContext,
    ): VerifyFunctionWithRequest =>
    async (req, issuer, profile, done) => {
        try {
            const { inviteCode } = req.session.oauth || {};
            req.session.oauth = {};
            const linkIntentConfirmed = consumeOpenIdLinkIntent(
                req,
                issuerType,
            );

            const openIdUser = createOpenIdUserFromProfile(
                profile,
                issuerOverride || issuer,
                issuerType,
                done,
            );

            if (openIdUser) {
                if (perOrgSso) {
                    const isAllowed = await req.services
                        .getOrganizationSsoService()
                        .isEmailDomainAllowedForOrgSso(
                            openIdUser.openId.email,
                            perOrgSso.organizationUuid,
                            perOrgSso.provider,
                        );
                    if (!isAllowed) {
                        Logger.error(
                            `Authentication failed: OpenID email domain is not allowed for the authenticating SSO method (org ${perOrgSso.organizationUuid}, provider ${perOrgSso.provider}).`,
                        );
                        return done(null, false, {
                            message:
                                'Authentication failed: email domain is not allowed for this login method.',
                        });
                    }
                }

                const user = await req.services
                    .getUserService()
                    .loginWithOpenId(
                        openIdUser,
                        req.user,
                        inviteCode,
                        undefined,
                        {
                            ip: getRequestClientAddress(req),
                            userAgent: req.get('user-agent'),
                        },
                        {
                            linkIntentConfirmed,
                            ssoOrganizationUuid: perOrgSso?.organizationUuid,
                        },
                    );
                return done(null, user);
            }
            return done(null, false, {
                message: 'Unexpected error processing user information',
            });
        } catch (e) {
            if (e instanceof LightdashError) {
                return done(null, false, { message: e.message });
            }
            Logger.warn(`Unexpected error while authorizing user: ${e}`);
            return done(null, false, {
                message: 'Unexpected error authorizing user',
            });
        }
    };

export const createGenericOidcPassportStrategy = async () => {
    const { oidc } = lightdashConfig.auth;
    const issuer = await Issuer.discover(oidc.metadataDocumentEndpoint!);

    const hasJwtConfig =
        (oidc.privateKeyFile || oidc.privateKeyFilePath) &&
        (oidc.x509PublicKeyCert || oidc.x509PublicKeyCertPath);

    const keySet = hasJwtConfig
        ? await buildJwtKeySet({
              certificateFilePath: oidc.x509PublicKeyCertPath,
              certificateFile: oidc.x509PublicKeyCert,
              keyFilePath: oidc.privateKeyFilePath,
              keyFile: oidc.privateKeyFile,
          })
        : undefined;

    const client = new issuer.Client(
        {
            client_id: oidc.clientId!,
            client_secret: oidc.clientSecret,
            token_endpoint_auth_signing_alg: oidc.authSigningAlg,
            token_endpoint_auth_method: oidc.authMethod,
        },
        keySet ? { keys: [keySet.jwk] } : undefined,
    );

    return new OpenIdClientStrategy(
        {
            client,
            usePKCE: !!keySet,
            passReqToCallback: true,
            params: {
                redirect_uri: new URL(
                    `/api/v1${oidc.callbackPath}`,
                    lightdashConfig.siteUrl,
                ).href,
            },
            extras: {
                ...(keySet
                    ? {
                          clientAssertionPayload: {
                              aud: issuer.metadata.issuer,
                              typ: 'JWT',
                          },
                      }
                    : {}),
            },
        },

        /**
         * This is compatible, but types differ from what's otherwise expected.
         */
        genericOidcHandler(
            OpenIdIdentityIssuerType.GENERIC_OIDC,
            issuer.metadata.issuer,
        ) as unknown as StrategyVerifyCallback<unknown>,
    );
};

/**
 * Builds a generic OIDC passport strategy from a plain config object using the
 * client-secret flow. Used by the per-org DB-stored config path. (The env-based
 * `createGenericOidcPassportStrategy` additionally supports the private_key_jwt
 * / x509 cert flow, which per-org config does not expose.)
 */
export const createGenericOidcStrategyForConfig = async (
    config: GenericOidcSsoConfig,
    organizationUuid?: string,
) => {
    const issuer = await Issuer.discover(config.metadataDocumentEndpoint);

    const client = new issuer.Client({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        token_endpoint_auth_method: 'client_secret_basic',
    });

    return new OpenIdClientStrategy(
        {
            client,
            passReqToCallback: true,
            params: {
                redirect_uri: new URL(
                    `/api/v1${lightdashConfig.auth.oidc.callbackPath}`,
                    lightdashConfig.siteUrl,
                ).href,
                scope: config.scopes || 'openid profile email',
            },
        },
        genericOidcHandler(
            OpenIdIdentityIssuerType.GENERIC_OIDC,
            issuer.metadata.issuer,
            organizationUuid
                ? {
                      organizationUuid,
                      provider: OrganizationSsoProvider.GENERIC_OIDC,
                  }
                : undefined,
        ) as unknown as StrategyVerifyCallback<unknown>,
    );
};
