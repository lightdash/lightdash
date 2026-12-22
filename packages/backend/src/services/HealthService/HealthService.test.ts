import { LightdashInstallType, LightdashMode } from '@lightdash/common';
import { createHmac } from 'crypto';
import { getDockerHubVersion } from '../../clients/DockerHub/DockerHub';
import {
    lightdashConfigMock,
    lightdashConfigWithAppRuntimeMock,
} from '../../config/lightdashConfig.mock';
import type { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { MigrationModel } from '../../models/MigrationModel/MigrationModel';
import { OrganizationModel } from '../../models/OrganizationModel';
import { OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';
import { InstanceBrandService } from '../InstanceBrandService/InstanceBrandService';
import { LicenseService } from '../LicenseService/LicenseService';
import type { ReadinessResult } from '../ReadinessService/ReadinessService';
import { HealthService } from './HealthService';
import { BaseResponse, userMock } from './HealthService.mock';

vi.mock('../../version', () => ({
    VERSION: '0.1.0',
}));

const organizationModel = {
    hasOrgs: vi.fn(async () => true),
};
vi.mock('../../clients/DockerHub/DockerHub', () => ({
    getDockerHubVersion: vi.fn(() => '0.2.7'),
}));

const migrationModel = {
    getMigrationStatus: vi.fn(() => ({
        status: 0,
        currentVersion: 'example',
    })),
};

// No per-org overrides — effective limits fall back to the instance defaults.
const organizationSettingsModel = {
    get: vi.fn(async () => ({ queryLimit: null, csvCellsLimit: null })),
};

const licenseService = new LicenseService({ licenseKey: null });
const invalidLicenseService = new LicenseService({
    licenseKey: 'invalid-license-key',
});
const validLicenseService = new LicenseService({
    licenseKey: 'valid-license-key',
});
vi.spyOn(validLicenseService, 'getLicenseStatus').mockReturnValue({
    hasLicenseKey: true,
    valid: true,
});

const featureFlagModelMock = {
    get: vi.fn(async ({ featureFlagId }: { featureFlagId: string }) => ({
        id: featureFlagId,
        enabled: false,
    })),
} as unknown as FeatureFlagModel;

const learnSandboxServiceMock = {
    isRuntimeAvailable: vi.fn(async () => false),
};

const instanceBrandService = new InstanceBrandService();

describe('health', () => {
    const healthService = new HealthService({
        organizationModel: organizationModel as unknown as OrganizationModel,
        lightdashConfig: lightdashConfigMock,
        licenseService,
        migrationModel: migrationModel as unknown as MigrationModel,
        organizationSettingsModel:
            organizationSettingsModel as unknown as OrganizationSettingsModel,
        featureFlagModel: featureFlagModelMock,
        learnSandboxService: learnSandboxServiceMock,
        instanceBrandService,
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    beforeEach(() => {
        process.env = {
            LIGHTDASH_INSTALL_TYPE: LightdashInstallType.UNKNOWN,
        };
    });

    it.each([
        { licensed: true, storage: true, expected: true },
        { licensed: false, storage: true, expected: false },
        { licensed: true, storage: false, expected: false },
    ])(
        'exposes managed analytics availability to the UI: %j',
        async ({ licensed, storage, expected }) => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: {
                    ...lightdashConfigMock,
                    usageEvents: {
                        ...lightdashConfigMock.usageEvents,
                        s3: storage
                            ? {
                                  endpoint: 'http://localhost:9000',
                                  bucket: 'test',
                                  region: 'us-east-1',
                              }
                            : null,
                    },
                },
                licenseService: licensed
                    ? validLicenseService
                    : invalidLicenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                featureFlagModel: featureFlagModelMock,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
            });
            expect(
                (await service.getHealthState(userMock)).hasManagedAnalytics,
            ).toBe(expected);
        },
    );

    it.each([
        { mode: LightdashMode.DEMO, expected: ['project-b', 'project-a'] },
        { mode: LightdashMode.DEFAULT, expected: [] },
    ])(
        'lists the demo project picker projects only in demo mode: $mode',
        async ({ mode, expected }) => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: {
                    ...lightdashConfigMock,
                    mode,
                    demo: {
                        projectPickerProjectUuids: ['project-b', 'project-a'],
                    },
                },
                licenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                featureFlagModel: featureFlagModelMock,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
            });
            expect(
                (await service.getHealthState(undefined)).demo
                    .projectPickerProjectUuids,
            ).toEqual(expected);
        },
    );

    it('Should get current and latest version', async () => {
        expect(await healthService.getHealthState(undefined)).toEqual(
            BaseResponse,
        );
    });
    it.each([null, 'test-license'])(
        'enables Snowflake AI based only on the Enterprise licence (%s)',
        async (licenseKey) => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: {
                    ...lightdashConfigMock,
                    license: {
                        ...lightdashConfigMock.license,
                        licenseKey,
                    },
                },
                licenseService: validLicenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                featureFlagModel: featureFlagModelMock,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
            });
            const health = await service.getHealthState(undefined);
            expect(health.auth.snowflakeAi.enabled).toBe(licenseKey !== null);
        },
    );
    it.each([
        ['no', licenseService, lightdashConfigWithAppRuntimeMock, false],
        [
            'an invalid',
            invalidLicenseService,
            lightdashConfigWithAppRuntimeMock,
            false,
        ],
        ['a valid', validLicenseService, lightdashConfigMock, false],
        [
            'a valid',
            validLicenseService,
            lightdashConfigWithAppRuntimeMock,
            true,
        ],
    ])(
        'reports the app runtime available only with a valid licence and a configured runtime (%s licence)',
        async (_licence, caseLicenseService, config, expected) => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: config,
                licenseService: caseLicenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
                featureFlagModel: featureFlagModelMock,
            });
            const health = await service.getHealthState(undefined);
            expect(health.dataApps.runtimeAvailable).toBe(expected);
        },
    );
    it.each([
        ['no', licenseService, true, false],
        ['an invalid', invalidLicenseService, true, false],
        ['a valid', validLicenseService, false, false],
        ['a valid', validLicenseService, true, true],
    ])(
        'reports ambient AI only with a valid licence and an Anthropic key (%s licence, key %s)',
        async (_licence, caseLicenseService, hasAnthropicKey, expected) => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: {
                    ...lightdashConfigMock,
                    ai: {
                        ...lightdashConfigMock.ai,
                        copilot: {
                            ...lightdashConfigMock.ai.copilot,
                            providers: {
                                ...lightdashConfigMock.ai.copilot.providers,
                                ...(hasAnthropicKey
                                    ? {
                                          anthropic: {
                                              apiKey: 'mock_anthropic_key',
                                          },
                                      }
                                    : {}),
                            },
                        },
                    },
                } as typeof lightdashConfigMock,
                licenseService: caseLicenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
                featureFlagModel: featureFlagModelMock,
            });
            const health = await service.getHealthState(undefined);
            expect(health.ai.isAmbientAiEnabled).toBe(expected);
        },
    );
    it.each([
        [true, true],
        [false, false],
    ])(
        'reports voice transcription available only with a transcription key (key %s)',
        async (hasTranscriptionKey, expected) => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: {
                    ...lightdashConfigMock,
                    ai: {
                        ...lightdashConfigMock.ai,
                        copilot: {
                            ...lightdashConfigMock.ai.copilot,
                            providers: {
                                ...lightdashConfigMock.ai.copilot.providers,
                                openai: hasTranscriptionKey
                                    ? lightdashConfigMock.ai.copilot.providers
                                          .openai
                                    : undefined,
                            },
                        },
                    },
                } as typeof lightdashConfigMock,
                licenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
                featureFlagModel: featureFlagModelMock,
            });
            const health = await service.getHealthState(undefined);
            expect(health.ai.voiceTranscriptionAvailable).toBe(expected);
            expect(JSON.stringify(health)).not.toContain(
                lightdashConfigMock.ai.copilot.providers.openai!.apiKey,
            );
        },
    );
    it('Should return last version as undefined when fails fetch', async () => {
        (getDockerHubVersion as import('vitest').Mock).mockImplementationOnce(
            () => undefined,
        );

        expect(await healthService.getHealthState(undefined)).toEqual({
            ...BaseResponse,
            latest: { version: undefined },
        });
    });

    it('Should return isAuthenticated true', async () => {
        expect(await healthService.getHealthState(userMock)).toEqual({
            ...BaseResponse,
            isAuthenticated: true,
        });
    });

    it('can disable the mobile login capability without changing its version', async () => {
        const service = new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig: {
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    mobileLogin: { enabled: false },
                },
            },
            licenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });

        expect(
            (await service.getHealthState(undefined)).auth.mobileLogin,
        ).toEqual({
            loginExperienceVersion: 1,
            available: false,
        });
    });

    it('returns independently configured mobile minimum versions', async () => {
        const service = new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig: {
                ...lightdashConfigMock,
                mobile: {
                    minimumSupportedVersion: {
                        android: '1.10',
                        ios: '2.3.4',
                    },
                },
            },
            licenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });

        await expect(service.getHealthState(undefined)).resolves.toEqual({
            ...BaseResponse,
            mobile: {
                minimumSupportedVersion: {
                    android: '1.10',
                    ios: '2.3.4',
                },
            },
        });
    });

    it('returns the scheduler job timeout as the export timeout', async () => {
        const service = new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig: {
                ...lightdashConfigMock,
                scheduler: {
                    ...lightdashConfigMock.scheduler,
                    jobTimeout: 600000,
                },
            },
            licenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });

        expect(
            (await service.getHealthState(undefined)).query.exportTimeoutMs,
        ).toBe(600000);
    });

    it('advertises playground projects only when a license key is configured', async () => {
        expect(
            (await healthService.getHealthState(undefined))
                .hasPlaygroundProjects,
        ).toBe(false);

        const licensedService = new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig: {
                ...lightdashConfigMock,
                license: {
                    licenseKey: 'test-license-key',
                    licenseCertificate: null,
                },
            },
            licenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });
        expect(
            (await licensedService.getHealthState(undefined))
                .hasPlaygroundProjects,
        ).toBe(true);
    });
    it.each([true, false])(
        'reports the instance config for pre-aggregates to every caller: %s',
        async (enabled) => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: {
                    ...lightdashConfigMock,
                    preAggregates: {
                        ...lightdashConfigMock.preAggregates,
                        enabled,
                    },
                },
                licenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                featureFlagModel: featureFlagModelMock,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
            });

            expect(
                (await service.getHealthState(userMock)).preAggregates,
            ).toEqual({ enabled });
            expect(
                (await service.getHealthState(undefined)).preAggregates,
            ).toEqual({ enabled });
        },
    );

    it('returns the enterprise license validation result', async () => {
        expect((await healthService.getHealthState(undefined)).license).toEqual(
            {
                hasLicenseKey: false,
                valid: false,
            },
        );

        const invalidService = new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig: lightdashConfigMock,
            licenseService: invalidLicenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });

        expect(
            (await invalidService.getHealthState(undefined)).license,
        ).toEqual({
            hasLicenseKey: true,
            valid: false,
        });

        const validatedService = new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig: lightdashConfigMock,
            licenseService: validLicenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });

        expect(
            (await validatedService.getHealthState(undefined)).license,
        ).toEqual({
            hasLicenseKey: true,
            valid: true,
        });
    });
    it('Should return localDbtEnabled false when in cloud beta mode', async () => {
        const service = new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig: {
                ...lightdashConfigMock,
                mode: LightdashMode.CLOUD_BETA,
            },
            licenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });
        expect(await service.getHealthState(undefined)).toEqual({
            ...BaseResponse,
            mode: LightdashMode.CLOUD_BETA,
            localDbtEnabled: false,
        });
    });
    it('Should return localDbtEnabled false when install type is heroku', async () => {
        process.env.LIGHTDASH_INSTALL_TYPE = LightdashInstallType.HEROKU;
        expect(await healthService.getHealthState(undefined)).toEqual({
            ...BaseResponse,
            localDbtEnabled: false,
        });
    });
    it('Should return requiresOrgRegistration true if there are no orgs in DB', async () => {
        (
            organizationModel.hasOrgs as import('vitest').Mock
        ).mockImplementationOnce(async () => false);

        expect(await healthService.getHealthState(undefined)).toEqual({
            ...BaseResponse,
            requiresOrgRegistration: true,
        });
    });

    describe('skipMigrationCheck', () => {
        it('checks migration status by default', async () => {
            await healthService.getHealthState(undefined);
            expect(migrationModel.getMigrationStatus).toHaveBeenCalledTimes(1);
        });

        it('accepts skipMigrationCheck as a no-op', async () => {
            const result = await healthService.getHealthState(undefined, {
                skipMigrationCheck: true,
            });
            expect(result).toEqual(BaseResponse);
            expect(migrationModel.getMigrationStatus).toHaveBeenCalledTimes(1);
        });

        it('reports when the database requires migration', async () => {
            (
                migrationModel.getMigrationStatus as import('vitest').Mock
            ).mockImplementationOnce(() => ({
                status: -1,
                currentVersion: 'example',
            }));
            await expect(
                healthService.getHealthState(undefined),
            ).resolves.toEqual({
                ...BaseResponse,
                requiresMigration: true,
            });
        });
    });

    it('reports a parked migration warning', async () => {
        const getReadiness = vi.fn(async (): Promise<ReadinessResult> => ({
            status: 'ready',
            warnings: ['migration_parked'],
        }));
        const service = new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig: lightdashConfigMock,
            licenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            readinessService: { getReadiness },
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });

        await expect(service.getHealthState(undefined)).resolves.toEqual({
            ...BaseResponse,
            migrationWarnings: ['migration_parked'],
        });
        expect(vi.mocked(getReadiness)).toHaveBeenCalledOnce();
    });

    describe('getPylonVerificationHash', () => {
        const testEmail = 'test@example.com';
        // Valid hex string (32 bytes = 64 hex chars)
        const testSecret =
            'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';

        it('Should return undefined verificationHash when no pylon secret is configured', async () => {
            const userWithEmail = { ...userMock, email: testEmail };
            const result = await healthService.getHealthState(userWithEmail);
            expect(result.pylon.verificationHash).toBeUndefined();
        });

        it('Should return undefined verificationHash when user has no email', async () => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: {
                    ...lightdashConfigMock,
                    pylon: {
                        ...lightdashConfigMock.pylon,
                        identityVerificationSecret: testSecret,
                    },
                },
                licenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                featureFlagModel: featureFlagModelMock,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
            });

            const result = await service.getHealthState(userMock);
            expect(result.pylon.verificationHash).toBeUndefined();
        });

        it('Should return correct HMAC hash when pylon secret and email are present', async () => {
            const service = new HealthService({
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                lightdashConfig: {
                    ...lightdashConfigMock,
                    pylon: {
                        ...lightdashConfigMock.pylon,
                        identityVerificationSecret: testSecret,
                    },
                },
                licenseService,
                migrationModel: migrationModel as unknown as MigrationModel,
                organizationSettingsModel:
                    organizationSettingsModel as unknown as OrganizationSettingsModel,
                featureFlagModel: featureFlagModelMock,
                learnSandboxService: learnSandboxServiceMock,
                instanceBrandService,
            });

            const userWithEmail = { ...userMock, email: testEmail };
            const result = await service.getHealthState(userWithEmail);

            // Calculate expected hash
            const secretBytes = Buffer.from(testSecret, 'hex');
            const expectedHash = createHmac('sha256', secretBytes)
                .update(testEmail)
                .digest('hex');

            expect(result.pylon.verificationHash).toBe(expectedHash);
        });
    });
});

describe('fast decisions in health', () => {
    const withKey = {
        ...lightdashConfigMock,
        ai: {
            ...lightdashConfigMock.ai,
            decisions: { ...lightdashConfigMock.ai.decisions, apiKey: 'test' },
        },
    };
    const build = (lightdashConfig: typeof lightdashConfigMock) =>
        new HealthService({
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            lightdashConfig,
            licenseService,
            migrationModel: migrationModel as unknown as MigrationModel,
            organizationSettingsModel:
                organizationSettingsModel as unknown as OrganizationSettingsModel,
            featureFlagModel: featureFlagModelMock,
            learnSandboxService: learnSandboxServiceMock,
            instanceBrandService,
        });

    it('is off without a decision key', async () => {
        expect(
            (await build(lightdashConfigMock).getHealthState(userMock)).ai
                .fastDecisionsEnabled,
        ).toBe(false);
    });

    it('is on with a decision key', async () => {
        expect(
            (await build(withKey).getHealthState(userMock)).ai
                .fastDecisionsEnabled,
        ).toBe(true);
    });
});

describe('AI analytics identifiers in health', () => {
    const analyticsProjectUuid = '11111111-1111-4111-8111-111111111111';
    const analyticsDashboardUuid = '22222222-2222-4222-8222-222222222222';
    const service = new HealthService({
        organizationModel: organizationModel as unknown as OrganizationModel,
        lightdashConfig: {
            ...lightdashConfigMock,
            ai: {
                ...lightdashConfigMock.ai,
                analyticsProjectUuid,
                analyticsDashboardUuid,
            },
        },
        licenseService,
        migrationModel: migrationModel as unknown as MigrationModel,
        organizationSettingsModel:
            organizationSettingsModel as unknown as OrganizationSettingsModel,
        featureFlagModel: featureFlagModelMock,
        learnSandboxService: learnSandboxServiceMock,
        instanceBrandService,
    });

    it('omits them for signed-out callers', async () => {
        const { ai } = await service.getHealthState(undefined);
        expect(ai.analyticsProjectUuid).toBeUndefined();
        expect(ai.analyticsDashboardUuid).toBeUndefined();
    });

    it('includes them for signed-in callers', async () => {
        const { ai } = await service.getHealthState(userMock);
        expect(ai.analyticsProjectUuid).toBe(analyticsProjectUuid);
        expect(ai.analyticsDashboardUuid).toBe(analyticsDashboardUuid);
    });
});
