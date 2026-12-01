import { resolveEffectiveOrganizationSettings } from '@lightdash/common';
import { type LightdashConfig } from '../../config/parseConfig';
import { type OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';
import { getOrganizationSettingsInstanceDefaults } from './getInstanceDefaults';

export const PERSONAL_ACCESS_TOKEN_POLICY_CACHE_TTL_MS = 30_000;

type CachedPolicy = { enabled: boolean; cachedUntil: number };

// Read on every token request and ability build, so each pod keeps a short-lived copy.
const cache = new Map<string, CachedPolicy>();

export const invalidatePersonalAccessTokenPolicyCache = (
    organizationUuid: string,
): void => {
    cache.delete(organizationUuid);
};

type PolicyArgs = {
    organizationSettingsModel: Pick<OrganizationSettingsModel, 'get'>;
    lightdashConfig: LightdashConfig;
    /** Null for a user with no organization: the instance setting applies. */
    organizationUuid: string | null;
    now?: number;
};

/** The one answer to "are personal access tokens on for this organization". */
export const arePersonalAccessTokensEnabled = async ({
    organizationSettingsModel,
    lightdashConfig,
    organizationUuid,
    now = Date.now(),
}: PolicyArgs): Promise<boolean> => {
    // Instance off wins without a read.
    if (lightdashConfig.auth?.pat?.enabled !== true) return false;
    if (organizationUuid === null) return true;
    const cached = cache.get(organizationUuid);
    if (cached && cached.cachedUntil > now) return cached.enabled;
    const { personalAccessTokensEnabled } =
        resolveEffectiveOrganizationSettings(
            await organizationSettingsModel.get(organizationUuid),
            getOrganizationSettingsInstanceDefaults(lightdashConfig),
        );
    const enabled = personalAccessTokensEnabled === true;
    cache.set(organizationUuid, {
        enabled,
        cachedUntil: now + PERSONAL_ACCESS_TOKEN_POLICY_CACHE_TTL_MS,
    });
    return enabled;
};

/** The `permissionsConfig.pat` every ability build for this organization takes. */
export const getPersonalAccessTokenPermissionsConfig = async (
    args: PolicyArgs,
): Promise<
    Pick<LightdashConfig['auth']['pat'], 'enabled' | 'allowedOrgRoles'>
> => ({
    enabled: await arePersonalAccessTokensEnabled(args),
    allowedOrgRoles: args.lightdashConfig.auth?.pat?.allowedOrgRoles ?? [],
});
