import { type HealthState } from '@lightdash/common';
import { useSsoProvidersForEmail } from '../user/useOpenIdentity';

export const useHasSocialLogin = (
    health: HealthState | undefined,
    email: string | undefined,
): boolean => {
    const { data: ssoProvidersForUser } = useSsoProvidersForEmail(email);
    if (!health) return false;
    const { google, okta, oneLogin, azuread, oidc } = health.auth;
    return (
        [google, okta, oneLogin, azuread, oidc].some(
            (provider) => provider.enabled,
        ) || (ssoProvidersForUser?.size ?? 0) > 0
    );
};
