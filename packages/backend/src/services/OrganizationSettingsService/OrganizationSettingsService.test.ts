import { Ability } from '@casl/ability';
import {
    ForbiddenError,
    ParameterError,
    type PossibleAbilities,
    type RegisteredAccount,
    type UpdateOrganizationSettings,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { type OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';
import { OrganizationSettingsService } from './OrganizationSettingsService';

const account = {
    organization: { organizationUuid: 'org-uuid', name: 'Acme' },
    user: {
        id: 'user-uuid',
        userUuid: 'user-uuid',
        ability: new Ability<PossibleAbilities>([
            { subject: 'Organization', action: 'manage' },
        ]),
    },
    authentication: { type: 'session' },
    isAnonymousUser: () => false,
    isServiceAccount: () => false,
} as unknown as RegisteredAccount;

// Raw row with no overrides — the resolver fills the rest with instance defaults.
const rawSettings = { queryLimit: null, csvCellsLimit: null };

const buildService = (licenseKey: string | null = null) => {
    const organizationSettingsModel = {
        get: vi.fn(async () => rawSettings),
        update: vi.fn(async () => rawSettings),
    } as unknown as OrganizationSettingsModel;

    const service = new OrganizationSettingsService({
        lightdashConfig: {
            ...lightdashConfigMock,
            license: { ...lightdashConfigMock.license, licenseKey },
        },
        organizationSettingsModel,
        personalAccessTokenModel: { countActiveForOrganization: vi.fn() },
    });
    return { service, organizationSettingsModel };
};

describe('OrganizationSettingsService — updates', () => {
    it('allows a csvCellsLimit update', async () => {
        const { service, organizationSettingsModel } = buildService();
        await service.updateOrganizationSettings(account, {
            csvCellsLimit: 50,
        });
        expect(organizationSettingsModel.update).toHaveBeenCalled();
    });

    it('allows a queryLimit update', async () => {
        const { service, organizationSettingsModel } = buildService();
        await service.updateOrganizationSettings(account, { queryLimit: 50 });
        expect(organizationSettingsModel.update).toHaveBeenCalled();
    });

    it('allows a non-limit update (scheduled delivery)', async () => {
        const { service, organizationSettingsModel } = buildService();
        await service.updateOrganizationSettings(account, {
            scheduledDeliveryExpirationSeconds: 3600,
        });
        expect(organizationSettingsModel.update).toHaveBeenCalled();
    });

    it('allows an invite link expiration from one to seven whole days', async () => {
        const { service, organizationSettingsModel } = buildService();
        await service.updateOrganizationSettings(account, {
            inviteLinkExpirationDays: 7,
        });
        expect(organizationSettingsModel.update).toHaveBeenCalledWith(
            'org-uuid',
            { inviteLinkExpirationDays: 7 },
        );
    });

    it.each([0, 1.5, 8, '7'])(
        'rejects invalid invite link expiration %s',
        async (inviteLinkExpirationDays) => {
            const { service, organizationSettingsModel } = buildService();
            await expect(
                service.updateOrganizationSettings(account, {
                    inviteLinkExpirationDays:
                        inviteLinkExpirationDays as number,
                }),
            ).rejects.toThrow(ParameterError);
            expect(organizationSettingsModel.update).not.toHaveBeenCalled();
        },
    );

    it('allows a maximum session length with a licence', async () => {
        const { service, organizationSettingsModel } = buildService('key');
        await service.updateOrganizationSettings(account, {
            sessionMaxLifetimeHours: 24,
        });
        expect(organizationSettingsModel.update).toHaveBeenCalledWith(
            'org-uuid',
            { sessionMaxLifetimeHours: 24 },
        );
    });

    it('rejects a maximum session length without a licence', async () => {
        const { service, organizationSettingsModel } = buildService();
        await expect(
            service.updateOrganizationSettings(account, {
                sessionMaxLifetimeHours: 24,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(organizationSettingsModel.update).not.toHaveBeenCalled();
    });

    it('clears the maximum session length without a licence', async () => {
        const { service, organizationSettingsModel } = buildService();
        await service.updateOrganizationSettings(account, {
            sessionMaxLifetimeHours: null,
        });
        expect(organizationSettingsModel.update).toHaveBeenCalledWith(
            'org-uuid',
            { sessionMaxLifetimeHours: null },
        );
    });

    it.each([0, 1.5, 8761, '24'])(
        'rejects invalid maximum session length %s',
        async (sessionMaxLifetimeHours) => {
            const { service, organizationSettingsModel } = buildService('key');
            await expect(
                service.updateOrganizationSettings(account, {
                    sessionMaxLifetimeHours: sessionMaxLifetimeHours as number,
                }),
            ).rejects.toThrow(ParameterError);
            expect(organizationSettingsModel.update).not.toHaveBeenCalled();
        },
    );

    it('allows valid CORS settings', async () => {
        const { service, organizationSettingsModel } = buildService();
        await service.updateOrganizationSettings(account, {
            corsAllowedDomains: [
                'https://app.example.com',
                '/^https:\\/\\/.*\\.example\\.com$/',
            ],
        });
        expect(organizationSettingsModel.update).toHaveBeenCalledWith(
            'org-uuid',
            {
                corsAllowedDomains: [
                    'https://app.example.com',
                    '/^https:\\/\\/.*\\.example\\.com$/',
                ],
            },
        );
    });

    it('rejects invalid CORS regex patterns', async () => {
        const { service, organizationSettingsModel } = buildService();
        await expect(
            service.updateOrganizationSettings(account, {
                corsAllowedDomains: ['/unterminated[/'],
            }),
        ).rejects.toThrow(ParameterError);
        expect(organizationSettingsModel.update).not.toHaveBeenCalled();
    });

    it('rejects broad CORS regex patterns', async () => {
        const { service, organizationSettingsModel } = buildService();
        await expect(
            service.updateOrganizationSettings(account, {
                corsAllowedDomains: ['/^https?:\\/\\/.*$/'],
            }),
        ).rejects.toThrow(ParameterError);
        expect(organizationSettingsModel.update).not.toHaveBeenCalled();
    });

    it('rejects invalid CORS origins', async () => {
        const { service, organizationSettingsModel } = buildService();
        await expect(
            service.updateOrganizationSettings(account, {
                corsAllowedDomains: ['https://app.example.com/path'],
            }),
        ).rejects.toThrow(ParameterError);
        expect(organizationSettingsModel.update).not.toHaveBeenCalled();
    });
});

describe('OrganizationSettingsService — data app captures', () => {
    const buildStatefulService = (capturesEnabledOnInstance = true) => {
        let stored: UpdateOrganizationSettings = {};
        const organizationSettingsModel = {
            get: async () => stored,
            update: async (
                _orgUuid: string,
                patch: UpdateOrganizationSettings,
            ) => {
                stored = { ...stored, ...patch };
                return stored;
            },
        } as unknown as OrganizationSettingsModel;
        return new OrganizationSettingsService({
            lightdashConfig: {
                ...lightdashConfigMock,
                appRuntime: {
                    ...lightdashConfigMock.appRuntime,
                    capturesEnabled: capturesEnabledOnInstance,
                },
            },
            organizationSettingsModel,
            personalAccessTokenModel: { countActiveForOrganization: vi.fn() },
        });
    };

    it('is on for an organization that has never changed it', async () => {
        const settings =
            await buildStatefulService().getOrganizationSettings(account);

        expect(settings.dataAppCapturesEnabled).toBe(true);
    });

    it('lets an organization turn it off and back on', async () => {
        const service = buildStatefulService();

        await service.updateOrganizationSettings(account, {
            dataAppCapturesEnabled: false,
        });
        let settings = await service.getOrganizationSettings(account);
        expect(settings.dataAppCapturesEnabled).toBe(false);

        await service.updateOrganizationSettings(account, {
            dataAppCapturesEnabled: true,
        });
        settings = await service.getOrganizationSettings(account);
        expect(settings.dataAppCapturesEnabled).toBe(true);
    });

    it('stays off when the instance env turns captures off, whatever the org sets', async () => {
        const service = buildStatefulService(false);

        await service.updateOrganizationSettings(account, {
            dataAppCapturesEnabled: true,
        });
        const settings = await service.getOrganizationSettings(account);

        expect(settings.dataAppCapturesEnabled).toBe(false);
    });
});

describe('OrganizationSettingsService — custom data app dependencies', () => {
    it('is off by default', async () => {
        const organizationSettingsModel = {
            get: vi.fn(async () => ({})),
        } as unknown as OrganizationSettingsModel;
        const service = new OrganizationSettingsService({
            lightdashConfig: lightdashConfigMock,
            organizationSettingsModel,
            personalAccessTokenModel: { countActiveForOrganization: vi.fn() },
        });

        const settings = await service.getOrganizationSettings(account);

        expect(settings.dataAppCustomDependenciesEnabled).toBe(false);
    });

    it('saves an admin turning it on', async () => {
        const { service, organizationSettingsModel } = buildService();
        await service.updateOrganizationSettings(account, {
            dataAppCustomDependenciesEnabled: true,
        });
        expect(organizationSettingsModel.update).toHaveBeenCalledWith(
            'org-uuid',
            { dataAppCustomDependenciesEnabled: true },
        );
    });

    it('rejects a value that is not a boolean', async () => {
        const { service, organizationSettingsModel } = buildService();
        await expect(
            service.updateOrganizationSettings(account, {
                dataAppCustomDependenciesEnabled:
                    null as unknown as UpdateOrganizationSettings['dataAppCustomDependenciesEnabled'],
            }),
        ).rejects.toThrow(ParameterError);
        expect(organizationSettingsModel.update).not.toHaveBeenCalled();
    });

    it('rejects a member without manage:Organization', async () => {
        const { service, organizationSettingsModel } = buildService();
        const member = {
            ...account,
            user: {
                ...account.user,
                ability: new Ability<PossibleAbilities>([]),
            },
        } as unknown as RegisteredAccount;
        await expect(
            service.updateOrganizationSettings(member, {
                dataAppCustomDependenciesEnabled: true,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(organizationSettingsModel.update).not.toHaveBeenCalled();
    });
});

describe('OrganizationSettingsService — personal access tokens', () => {
    const build = ({
        instanceEnabled,
        storedValue,
        canManage = true,
    }: {
        instanceEnabled: boolean;
        storedValue: boolean | null;
        canManage?: boolean;
    }) => {
        let stored = { personalAccessTokensEnabled: storedValue };
        const organizationUuid = `org-${Math.random()}`;
        const organizationSettingsModel = {
            get: vi.fn(async () => stored),
            update: vi.fn(
                async (_orgUuid: string, patch: UpdateOrganizationSettings) => {
                    stored = { ...stored, ...patch } as typeof stored;
                    return stored;
                },
            ),
        } as unknown as OrganizationSettingsModel;
        const service = new OrganizationSettingsService({
            lightdashConfig: {
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    pat: {
                        ...lightdashConfigMock.auth.pat,
                        enabled: instanceEnabled,
                    },
                },
            },
            organizationSettingsModel,
            personalAccessTokenModel: {
                countActiveForOrganization: vi.fn(async () => 3),
            },
        });
        const caller = {
            ...account,
            organization: { organizationUuid, name: 'Acme' },
            user: {
                ...account.user,
                ability: new Ability<PossibleAbilities>([
                    {
                        subject: 'Organization',
                        action: canManage ? 'manage' : 'view',
                    },
                ]),
            },
        } as unknown as RegisteredAccount;
        return { service, caller };
    };

    it('reports on, with the active token count, for an admin', async () => {
        const { service, caller } = build({
            instanceEnabled: true,
            storedValue: null,
        });
        await expect(
            service.getPersonalAccessTokenStatus(caller),
        ).resolves.toEqual({
            enabled: true,
            disabledBy: null,
            activeTokenCount: 3,
        });
    });

    it('takes effect on the next read after an admin turns it off, then on again', async () => {
        const { service, caller } = build({
            instanceEnabled: true,
            storedValue: null,
        });
        await service.getPersonalAccessTokenStatus(caller);
        const off = await service.updateOrganizationSettings(caller, {
            personalAccessTokensEnabled: false,
        });
        expect(off.personalAccessTokensEnabled).toBe(false);
        await expect(
            service.getPersonalAccessTokenStatus(caller),
        ).resolves.toMatchObject({
            enabled: false,
            disabledBy: 'organization',
        });
        await service.updateOrganizationSettings(caller, {
            personalAccessTokensEnabled: true,
        });
        await expect(
            service.getPersonalAccessTokenStatus(caller),
        ).resolves.toMatchObject({ enabled: true, disabledBy: null });
    });

    it('reports the instance as the reason when the instance is off', async () => {
        const { service, caller } = build({
            instanceEnabled: false,
            storedValue: true,
        });
        await expect(
            service.getPersonalAccessTokenStatus(caller),
        ).resolves.toMatchObject({ enabled: false, disabledBy: 'instance' });
        const settings = await service.getOrganizationSettings(caller);
        expect(settings.personalAccessTokensEnabled).toBe(false);
    });

    it('lets any member read the status but hides the token count', async () => {
        const { service, caller } = build({
            instanceEnabled: true,
            storedValue: false,
            canManage: false,
        });
        await expect(
            service.getPersonalAccessTokenStatus(caller),
        ).resolves.toEqual({
            enabled: false,
            disabledBy: 'organization',
            activeTokenCount: null,
        });
    });

    it('only lets someone who manages the organization change it', async () => {
        const { service, caller } = build({
            instanceEnabled: true,
            storedValue: null,
            canManage: false,
        });
        await expect(
            service.updateOrganizationSettings(caller, {
                personalAccessTokensEnabled: false,
            }),
        ).rejects.toThrow(ForbiddenError);
    });
});
