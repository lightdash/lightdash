import { type LightdashConfig } from '../../../config/parseConfig';

type OAuthClientsConfig = Pick<LightdashConfig, 'liveSources' | 'auth'>;

/** The Google sign-in client, when one is configured. */
export const getGoogleOAuthClient = (
    config: OAuthClientsConfig,
): {
    clientId: string;
    clientSecret: string;
} | null => {
    const { oauth2ClientId, oauth2ClientSecret } = config.auth.google;
    return oauth2ClientId && oauth2ClientSecret
        ? { clientId: oauth2ClientId, clientSecret: oauth2ClientSecret }
        : null;
};

/** The secret of whichever configured sign-in client issued a connection's tokens. */
export const getOAuthClientSecret = (
    config: OAuthClientsConfig,
    clientId: string,
): string | null => {
    const { oauthClientId, oauthClientSecret } = config.liveSources.posthog;
    if (clientId === oauthClientId) return oauthClientSecret ?? null;
    const linkedInAds = config.liveSources.linkedinAds;
    if (clientId === linkedInAds.oauthClientId) {
        return linkedInAds.oauthClientSecret ?? null;
    }
    const { salesforce } = config.liveSources;
    if (clientId === salesforce.oauthClientId) {
        return salesforce.oauthClientSecret ?? null;
    }
    const google = getGoogleOAuthClient(config);
    return google && clientId === google.clientId ? google.clientSecret : null;
};
