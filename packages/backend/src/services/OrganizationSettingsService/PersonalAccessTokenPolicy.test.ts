import { OrganizationMemberRole } from '@lightdash/common';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { type LightdashConfig } from '../../config/parseConfig';
import {
    arePersonalAccessTokensEnabled,
    getPersonalAccessTokenPermissionsConfig,
    invalidatePersonalAccessTokenPolicyCache,
    PERSONAL_ACCESS_TOKEN_POLICY_CACHE_TTL_MS,
} from './PersonalAccessTokenPolicy';

const NOW = 1_800_000_000_000;

const configWith = (enabled: boolean): LightdashConfig => ({
    ...lightdashConfigMock,
    auth: {
        ...lightdashConfigMock.auth,
        pat: {
            enabled,
            allowedOrgRoles: [OrganizationMemberRole.ADMIN],
            maxExpirationTimeInDays: undefined,
        },
    },
});

const modelStoring = (stored: boolean | null) => {
    const state = { stored };
    const get = vi.fn(async () => ({
        personalAccessTokensEnabled: state.stored,
    }));
    return { state, get, model: { get } as never };
};

// Each test gets its own organization so the module cache never leaks.
let organizationUuid = '';
beforeEach(() => {
    organizationUuid = `org-${Math.random()}`;
});

describe('arePersonalAccessTokensEnabled', () => {
    it('is on for an organization that never changed the setting', async () => {
        const { model } = modelStoring(null);
        await expect(
            arePersonalAccessTokensEnabled({
                organizationSettingsModel: model,
                lightdashConfig: configWith(true),
                organizationUuid,
            }),
        ).resolves.toBe(true);
    });

    it('is off once the organization turns it off, and on again after', async () => {
        const { model, state } = modelStoring(false);
        const args = {
            organizationSettingsModel: model,
            lightdashConfig: configWith(true),
            organizationUuid,
        };
        await expect(arePersonalAccessTokensEnabled(args)).resolves.toBe(false);
        state.stored = true;
        invalidatePersonalAccessTokenPolicyCache(organizationUuid);
        await expect(arePersonalAccessTokensEnabled(args)).resolves.toBe(true);
    });

    it('is off for every organization when the instance is off, without a read', async () => {
        const { model, get } = modelStoring(true);
        await expect(
            arePersonalAccessTokensEnabled({
                organizationSettingsModel: model,
                lightdashConfig: configWith(false),
                organizationUuid,
            }),
        ).resolves.toBe(false);
        expect(get).not.toHaveBeenCalled();
    });

    it('uses the instance setting for a user with no organization', async () => {
        const { model, get } = modelStoring(false);
        await expect(
            arePersonalAccessTokensEnabled({
                organizationSettingsModel: model,
                lightdashConfig: configWith(true),
                organizationUuid: null,
            }),
        ).resolves.toBe(true);
        expect(get).not.toHaveBeenCalled();
    });

    it('reads the database once per organization per cache window', async () => {
        const { model, get, state } = modelStoring(true);
        const args = {
            organizationSettingsModel: model,
            lightdashConfig: configWith(true),
            organizationUuid,
        };
        await arePersonalAccessTokensEnabled({ ...args, now: NOW });
        state.stored = false;
        // Another pod flipped it: this pod keeps its copy until the window ends.
        await expect(
            arePersonalAccessTokensEnabled({
                ...args,
                now: NOW + PERSONAL_ACCESS_TOKEN_POLICY_CACHE_TTL_MS - 1,
            }),
        ).resolves.toBe(true);
        expect(get).toHaveBeenCalledTimes(1);
        await expect(
            arePersonalAccessTokensEnabled({
                ...args,
                now: NOW + PERSONAL_ACCESS_TOKEN_POLICY_CACHE_TTL_MS,
            }),
        ).resolves.toBe(false);
        expect(get).toHaveBeenCalledTimes(2);
    });
});

describe('getPersonalAccessTokenPermissionsConfig', () => {
    it('keeps the instance role allowlist and applies the organization switch', async () => {
        const { model } = modelStoring(false);
        await expect(
            getPersonalAccessTokenPermissionsConfig({
                organizationSettingsModel: model,
                lightdashConfig: configWith(true),
                organizationUuid,
            }),
        ).resolves.toEqual({
            enabled: false,
            allowedOrgRoles: [OrganizationMemberRole.ADMIN],
        });
    });
});
