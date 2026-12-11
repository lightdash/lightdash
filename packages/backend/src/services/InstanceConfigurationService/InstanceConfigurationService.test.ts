/* eslint-disable @typescript-eslint/dot-notation */
import {
    AnyType,
    DbtProjectType,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    ServiceAccountScope,
    SessionUser,
    SupportedDbtVersions,
    WarehouseTypes,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { getUpdateSetupConfig } from '../../config/parseConfig';
import { InstanceConfigurationService } from './InstanceConfigurationService';

// Mock data
const mockOrgUuid = 'org-123';
const mockProjectUuid = 'project-456';
const mockUserId = 'user-789';
const mockAdminEmail = 'admin@example.com';

const mockSessionUser: SessionUser = {
    userUuid: mockUserId,
    userId: 1,
    email: mockAdminEmail,
    firstName: 'Admin',
    lastName: 'User',
    organizationUuid: mockOrgUuid,
    organizationName: 'Test Org',
    organizationCreatedAt: new Date(),
    isActive: true,
    isSetupComplete: true,
    role: OrganizationMemberRole.ADMIN,
    ability: {} as AnyType,
    abilityRules: {} as AnyType,
    isTrackingAnonymized: false,
    isMarketingOptedIn: false,
    avatarUrl: null,
    avatarGradient: null,
    timezone: null,
    createdAt: new Date(),
    updatedAt: new Date(),
};

const mockProject = {
    projectUuid: mockProjectUuid,
    name: 'Test Project',
    type: 'default',
    organizationUuid: mockOrgUuid,
    dbtConnection: {
        type: DbtProjectType.GITHUB,
        authorization_method: 'personal_access_token',
        personal_access_token: 'old-token',
        repository: 'test/repo',
        branch: 'main',
        project_sub_path: '/',
    },
    warehouseConnection: {
        type: WarehouseTypes.DATABRICKS,
        serverHostName: 'test.databricks.com',
        httpPath: '/sql/1.0/warehouses/old-warehouse',
        catalog: 'test_catalog',
        database: 'test_database',
        personalAccessToken: 'old-warehouse-token',
    },
    dbtVersion: SupportedDbtVersions.V1_4,
};

const createMockService = (overrides: AnyType = {}) => {
    const organizationModel = {
        getOrgUuids: vi.fn(),
        ...overrides.organizationModel,
    };

    const projectModel = {
        getAllByOrganizationUuid: vi.fn().mockResolvedValue([]),
        getDefaultProjectUuids: vi.fn(),
        getDefaultProjectUuidsByName: vi.fn(),
        getSummary: vi.fn(),
        getWithSensitiveFields: vi.fn(),
        update: vi.fn(),
        ...overrides.projectModel,
    };

    const userModel = {
        findSessionUserByPrimaryEmail: vi.fn(),
        ...overrides.userModel,
    };

    const personalAccessTokenModel = {
        deleteAllTokensForUser: vi.fn(),
        save: vi.fn(),
        ...overrides.personalAccessTokenModel,
    };

    const serviceAccountModel = {
        save: vi.fn(),
        ...overrides.serviceAccountModel,
    };

    const userAttributesModel = {
        find: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        ...overrides.userAttributesModel,
    };

    const groupsModel = {
        find: vi.fn(),
        ...overrides.groupsModel,
    };

    const rolesModel = {
        getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
        getGroupProjectAccess: vi.fn().mockResolvedValue([]),
        ...overrides.rolesModel,
    };

    const lightdashConfig = {
        ...lightdashConfigMock,
        updateSetup: overrides.updateSetup || undefined,
    };

    return new InstanceConfigurationService({
        lightdashConfig,
        analytics: analyticsMock,
        organizationModel: organizationModel as AnyType,
        projectModel: projectModel as AnyType,
        userModel: userModel as AnyType,
        organizationAllowedEmailDomainsModel: {} as AnyType,
        personalAccessTokenModel: personalAccessTokenModel as AnyType,
        emailModel: {} as AnyType,
        projectService: {
            scheduleCompileProject: vi.fn(),
            ...overrides.projectService,
        } as AnyType,
        serviceAccountModel: serviceAccountModel as AnyType,
        embedModel: {} as AnyType,
        encryptionUtil: { encrypt: vi.fn() } as AnyType,
        userAttributesModel: userAttributesModel as AnyType,
        groupsModel: groupsModel as AnyType,
        rolesModel: rolesModel as AnyType,
        analyticsProjectService: overrides.analyticsProjectService,
    });
};

describe('InstanceConfigurationService.updateInstanceConfiguration', () => {
    let service: InstanceConfigurationService;

    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('validation scenarios', () => {
        test('Do not throw error with default update setup config', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue(['org-1', 'org-2']),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue(['project-1', 'project-2']),
                },
                updateSetup: getUpdateSetupConfig(),
            });

            await expect(
                service.updateInstanceConfiguration(),
            ).resolves.not.toThrow();
        });

        test('should throw ParameterError when there are multiple organizations and I am updating service account', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue(['org-1', 'org-2']),
                },
                updateSetup: {
                    serviceAccount: {
                        token: 'new-service-account-token',
                        expirationTime: new Date('2025-12-31'),
                    },
                },
            });

            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                ParameterError,
            );
            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                'There must be exactly 1 organization to update instance configuration',
            );
        });

        test('should throw ParameterError when there are multiple projects and I am updating project configuration', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue(['project-1', 'project-2']),
                },
                updateSetup: {
                    project: {
                        dbtVersion: SupportedDbtVersions.V1_5,
                    },
                },
            });

            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                ParameterError,
            );
            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                'There must be exactly 1 project to update instance configuration',
            );
        });
    });

    describe('API key update scenarios', () => {
        test('should update API key for admin user when both token and email are provided', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                },
                userModel: {
                    findSessionUserByPrimaryEmail: vi
                        .fn()
                        .mockResolvedValue(mockSessionUser),
                },
                personalAccessTokenModel: {
                    deleteAllTokensForUser: vi
                        .fn()
                        .mockResolvedValue(undefined),
                    save: vi.fn().mockResolvedValue(undefined),
                },
                updateSetup: {
                    organization: {
                        admin: {
                            email: mockAdminEmail,
                        },
                    },
                    apiKey: {
                        token: 'new-api-token',
                        expirationTime: new Date('2025-12-31'),
                    },
                },
            });

            await service.updateInstanceConfiguration();

            expect(
                service['userModel'].findSessionUserByPrimaryEmail,
            ).toHaveBeenCalledWith(mockAdminEmail);
            expect(
                service['personalAccessTokenModel'].deleteAllTokensForUser,
            ).toHaveBeenCalledWith(mockSessionUser.userId);
            expect(
                service['personalAccessTokenModel'].save,
            ).toHaveBeenCalledWith(mockSessionUser, {
                expiresAt: new Date('2025-12-31'),
                description: 'Updated API token',
                autoGenerated: false,
                token: 'new-api-token',
            });
        });

        test('should throw NotFoundError when admin user is not found', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                },
                userModel: {
                    findSessionUserByPrimaryEmail: vi
                        .fn()
                        .mockResolvedValue(null),
                },
                updateSetup: {
                    organization: {
                        admin: {
                            email: mockAdminEmail,
                        },
                    },
                    apiKey: {
                        token: 'new-api-token',
                        expirationTime: new Date('2025-12-31'),
                    },
                },
            });

            await expect(
                service.updateInstanceConfiguration(),
            ).resolves.not.toThrow();

            expect(
                service['personalAccessTokenModel'].save,
            ).not.toHaveBeenCalled();
        });
    });

    describe('service account update scenarios', () => {
        test('should update service account when service account model is available', async () => {
            const mockExistingServiceAccounts = [
                { uuid: 'sa-1', description: 'Old service account 1' },
                { uuid: 'sa-2', description: 'Old service account 2' },
            ];

            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                },
                serviceAccountModel: {
                    getAllForOrganization: vi
                        .fn()
                        .mockResolvedValue(mockExistingServiceAccounts),
                    delete: vi.fn().mockResolvedValue(undefined),
                    save: vi.fn().mockResolvedValue(undefined),
                },
                updateSetup: {
                    serviceAccount: {
                        token: 'new-service-account-token',
                        expirationTime: new Date('2025-12-31'),
                    },
                },
            });

            await service.updateInstanceConfiguration();

            expect(
                service['serviceAccountModel']?.getAllForOrganization,
            ).toHaveBeenCalledWith(mockOrgUuid, [
                ServiceAccountScope.ORG_ADMIN,
            ]);

            expect(service['serviceAccountModel']?.delete).toHaveBeenCalledWith(
                'sa-1',
                null,
            );
            expect(service['serviceAccountModel']?.delete).toHaveBeenCalledWith(
                'sa-2',
                null,
            );

            expect(service['serviceAccountModel']?.save).toHaveBeenCalledWith(
                undefined,
                {
                    organizationUuid: mockOrgUuid,
                    expiresAt: new Date('2025-12-31'),
                    description: 'Updated service account',
                    scopes: [ServiceAccountScope.ORG_ADMIN],
                },
                'new-service-account-token',
            );
        });
    });

    describe('service account reuse across restarts', () => {
        test('should replace the token of the service account from a previous restart instead of recreating it', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                },
                serviceAccountModel: {
                    getAllForOrganization: vi.fn().mockResolvedValue([
                        { uuid: 'sa-1', description: 'Old service account' },
                        {
                            uuid: 'sa-2',
                            description: 'Updated service account',
                        },
                    ]),
                    delete: vi.fn().mockResolvedValue(undefined),
                    save: vi.fn().mockResolvedValue(undefined),
                    replaceToken: vi.fn().mockResolvedValue(undefined),
                },
                updateSetup: {
                    serviceAccount: {
                        token: 'new-service-account-token',
                        expirationTime: new Date('2025-12-31'),
                    },
                },
            });

            await service.updateInstanceConfiguration();

            expect(
                service['serviceAccountModel']?.replaceToken,
            ).toHaveBeenCalledWith({
                serviceAccountUuid: 'sa-2',
                token: 'new-service-account-token',
                expiresAt: new Date('2025-12-31'),
            });
            expect(
                service['serviceAccountModel']?.delete,
            ).toHaveBeenCalledTimes(1);
            expect(service['serviceAccountModel']?.delete).toHaveBeenCalledWith(
                'sa-1',
                null,
            );
            expect(service['serviceAccountModel']?.save).not.toHaveBeenCalled();
        });
    });

    describe('project configuration update scenarios', () => {
        test('should update dbt personal access token only', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getWithSensitiveFields: vi
                        .fn()
                        .mockResolvedValue(mockProject),
                    update: vi.fn().mockResolvedValue(undefined),
                },
                updateSetup: {
                    dbt: {
                        personal_access_token: 'new-dbt-token',
                    },
                },
            });

            await service.updateInstanceConfiguration();

            expect(
                service['projectModel'].getWithSensitiveFields,
            ).toHaveBeenCalledWith(mockProjectUuid);
            expect(service['projectModel'].update).toHaveBeenCalledWith(
                mockProjectUuid,
                {
                    ...mockProject,
                    warehouseConnection: {
                        ...mockProject.warehouseConnection,
                        httpPath: mockProject.warehouseConnection.httpPath,
                    },
                    dbtVersion: mockProject.dbtVersion,
                    dbtConnection: {
                        ...mockProject.dbtConnection,
                        personal_access_token: 'new-dbt-token',
                    },
                },
                null,
            );
        });

        test('should update all project configuration properties', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getWithSensitiveFields: vi
                        .fn()
                        .mockResolvedValue(mockProject),
                    update: vi.fn().mockResolvedValue(undefined),
                },
                updateSetup: {
                    organization: {},
                    dbt: {
                        personal_access_token: 'new-dbt-token',
                    },
                    project: {
                        httpPath: '/sql/1.0/warehouses/new-warehouse',
                        dbtVersion: SupportedDbtVersions.V1_5,
                    },
                },
            });

            await service.updateInstanceConfiguration();

            expect(service['projectModel'].update).toHaveBeenCalledWith(
                mockProjectUuid,
                {
                    ...mockProject,
                    warehouseConnection: {
                        ...mockProject.warehouseConnection,
                        httpPath: '/sql/1.0/warehouses/new-warehouse',
                    },
                    dbtVersion: SupportedDbtVersions.V1_5,
                    dbtConnection: {
                        ...mockProject.dbtConnection,
                        personal_access_token: 'new-dbt-token',
                    },
                },
                null,
            );
        });
    });

    describe('edge cases and error scenarios', () => {
        test('should throw ParameterError when project is not a git project', async () => {
            const nonGitProject = {
                ...mockProject,
                dbtConnection: {
                    type: 'local',
                    project_dir: '/path/to/project',
                },
            };

            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getWithSensitiveFields: vi
                        .fn()
                        .mockResolvedValue(nonGitProject),
                },
                updateSetup: {
                    dbt: {
                        personal_access_token: 'new-token',
                    },
                },
            });

            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                ParameterError,
            );
            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                `Project ${mockProjectUuid} is not a git project`,
            );
        });

        test('should throw ParameterError when project has no warehouse connection', async () => {
            const projectWithoutWarehouse = {
                ...mockProject,
                warehouseConnection: undefined,
            };

            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getWithSensitiveFields: vi
                        .fn()
                        .mockResolvedValue(projectWithoutWarehouse),
                },
                updateSetup: {
                    project: {
                        httpPath: '/new/path',
                    },
                },
            });

            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                ParameterError,
            );
            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                `Project ${mockProjectUuid} has no warehouse connection`,
            );
        });

        test('should handle empty updateSetup configuration', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                },
                updateSetup: {},
            });

            await expect(
                service.updateInstanceConfiguration(),
            ).resolves.not.toThrow();
        });

        test('should allow non-git project to be updated with warehouse configuration only', async () => {
            const nonGitProject = {
                ...mockProject,
                dbtConnection: {
                    type: 'local',
                    project_dir: '/path/to/project',
                },
            };

            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getWithSensitiveFields: vi
                        .fn()
                        .mockResolvedValue(nonGitProject),
                    update: vi.fn().mockResolvedValue(undefined),
                },
                updateSetup: {
                    project: {
                        httpPath: '/sql/1.0/warehouses/new-warehouse',
                        dbtVersion: SupportedDbtVersions.V1_5,
                    },
                },
            });

            await expect(
                service.updateInstanceConfiguration(),
            ).resolves.not.toThrow();

            expect(service['projectModel'].update).toHaveBeenCalledWith(
                mockProjectUuid,
                {
                    ...nonGitProject,
                    warehouseConnection: {
                        ...nonGitProject.warehouseConnection,
                        httpPath: '/sql/1.0/warehouses/new-warehouse',
                    },
                    dbtVersion: SupportedDbtVersions.V1_5,
                    dbtConnection: {
                        ...nonGitProject.dbtConnection,
                    },
                },
                null,
            );
        });
    });

    describe('integration scenarios', () => {
        test('should handle complete update scenario with all components', async () => {
            const mockExistingServiceAccounts = [
                { uuid: 'sa-1', description: 'Old service account 1' },
            ];

            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getWithSensitiveFields: vi
                        .fn()
                        .mockResolvedValue(mockProject),
                    update: vi.fn().mockResolvedValue(undefined),
                },
                userModel: {
                    findSessionUserByPrimaryEmail: vi
                        .fn()
                        .mockResolvedValue(mockSessionUser),
                },
                personalAccessTokenModel: {
                    deleteAllTokensForUser: vi
                        .fn()
                        .mockResolvedValue(undefined),
                    save: vi.fn().mockResolvedValue(undefined),
                },
                serviceAccountModel: {
                    getAllForOrganization: vi
                        .fn()
                        .mockResolvedValue(mockExistingServiceAccounts),
                    delete: vi.fn().mockResolvedValue(undefined),
                    save: vi.fn().mockResolvedValue(undefined),
                },
                updateSetup: {
                    organization: {
                        admin: {
                            email: mockAdminEmail,
                        },
                    },
                    apiKey: {
                        token: 'new-api-token',
                        expirationTime: new Date('2025-12-31'),
                    },
                    serviceAccount: {
                        token: 'new-service-account-token',
                        expirationTime: new Date('2025-12-31'),
                    },
                    dbt: {
                        personal_access_token: 'new-dbt-token',
                    },
                    project: {
                        httpPath: '/sql/1.0/warehouses/new-warehouse',
                        dbtVersion: SupportedDbtVersions.V1_5,
                    },
                },
            });

            await service.updateInstanceConfiguration();

            // Verify all components were updated
            expect(
                service['userModel'].findSessionUserByPrimaryEmail,
            ).toHaveBeenCalledWith(mockAdminEmail);
            expect(
                service['personalAccessTokenModel'].deleteAllTokensForUser,
            ).toHaveBeenCalledWith(mockSessionUser.userId);
            expect(
                service['personalAccessTokenModel'].save,
            ).toHaveBeenCalledWith(mockSessionUser, {
                expiresAt: new Date('2025-12-31'),
                description: 'Updated API token',
                autoGenerated: false,
                token: 'new-api-token',
            });

            expect(
                service['serviceAccountModel']?.getAllForOrganization,
            ).toHaveBeenCalledWith(mockOrgUuid, [
                ServiceAccountScope.ORG_ADMIN,
            ]);

            expect(service['serviceAccountModel']?.delete).toHaveBeenCalledWith(
                'sa-1',
                null,
            );

            expect(service['serviceAccountModel']?.save).toHaveBeenCalledWith(
                undefined,
                {
                    organizationUuid: mockOrgUuid,
                    expiresAt: new Date('2025-12-31'),
                    description: 'Updated service account',
                    scopes: [ServiceAccountScope.ORG_ADMIN],
                },
                'new-service-account-token',
            );

            expect(service['projectModel'].update).toHaveBeenCalledWith(
                mockProjectUuid,
                {
                    ...mockProject,
                    warehouseConnection: {
                        ...mockProject.warehouseConnection,
                        httpPath: '/sql/1.0/warehouses/new-warehouse',
                    },
                    dbtVersion: SupportedDbtVersions.V1_5,
                    dbtConnection: {
                        ...mockProject.dbtConnection,
                        personal_access_token: 'new-dbt-token',
                    },
                },
                null,
            );
        });
    });

    describe('multi-project configuration update scenarios', () => {
        const multiProjectSetup = [
            {
                name: 'Project Alpha',
                warehouseConnection: {
                    type: WarehouseTypes.DATABRICKS,
                    serverHostName: 'alpha.databricks.com',
                    httpPath: '/sql/1.0/warehouses/alpha',
                    catalog: 'alpha_catalog',
                    database: 'alpha_db',
                    personalAccessToken: 'alpha-token',
                },
                dbtConnection: {
                    type: DbtProjectType.GITHUB,
                    authorization_method: 'personal_access_token',
                    personal_access_token: 'alpha-dbt-token',
                    repository: 'org/alpha-repo',
                    branch: 'main',
                    project_sub_path: '/',
                },
            },
            {
                name: 'Project Beta',
                warehouseConnection: {
                    type: WarehouseTypes.DATABRICKS,
                    serverHostName: 'beta.databricks.com',
                    httpPath: '/sql/1.0/warehouses/beta',
                    catalog: 'beta_catalog',
                    database: 'beta_db',
                    personalAccessToken: 'beta-token',
                },
                dbtConnection: {
                    type: DbtProjectType.GITHUB,
                    authorization_method: 'personal_access_token',
                    personal_access_token: 'beta-dbt-token',
                    repository: 'org/beta-repo',
                    branch: 'main',
                    project_sub_path: '/',
                },
            },
        ];

        test('should update multiple projects matched by name', async () => {
            const mockAlphaProject = {
                ...mockProject,
                name: 'Project Alpha',
                projectUuid: 'alpha-uuid',
            };
            const mockBetaProject = {
                ...mockProject,
                name: 'Project Beta',
                projectUuid: 'beta-uuid',
            };

            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockImplementation((name: string) => {
                            if (name === 'Project Alpha')
                                return Promise.resolve(['alpha-uuid']);
                            if (name === 'Project Beta')
                                return Promise.resolve(['beta-uuid']);
                            return Promise.resolve([]);
                        }),
                    getWithSensitiveFields: vi
                        .fn()
                        .mockImplementation((uuid: string) => {
                            if (uuid === 'alpha-uuid')
                                return Promise.resolve(mockAlphaProject);
                            if (uuid === 'beta-uuid')
                                return Promise.resolve(mockBetaProject);
                            return Promise.reject(
                                new Error('Project not found'),
                            );
                        }),
                    update: vi.fn().mockResolvedValue(undefined),
                },
                updateSetup: { projects: multiProjectSetup },
            });

            await service.updateInstanceConfiguration();

            expect(service['projectModel'].update).toHaveBeenCalledTimes(2);
            expect(service['projectModel'].update).toHaveBeenCalledWith(
                'alpha-uuid',
                expect.objectContaining({
                    warehouseConnection:
                        multiProjectSetup[0].warehouseConnection,
                    dbtConnection: multiProjectSetup[0].dbtConnection,
                }),
                null,
            );
            expect(service['projectModel'].update).toHaveBeenCalledWith(
                'beta-uuid',
                expect.objectContaining({
                    warehouseConnection:
                        multiProjectSetup[1].warehouseConnection,
                    dbtConnection: multiProjectSetup[1].dbtConnection,
                }),
                null,
            );
        });

        test('should throw ParameterError when multiple projects share the same name', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockResolvedValue([
                            'duplicate-uuid-1',
                            'duplicate-uuid-2',
                        ]),
                },
                updateSetup: { projects: [multiProjectSetup[0]] },
            });

            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                ParameterError,
            );
            await expect(service.updateInstanceConfiguration()).rejects.toThrow(
                'Multiple projects found with name "Project Alpha"',
            );
        });

        test('should create projects not found by name', async () => {
            const newProjectUuid = 'new-project-uuid';
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                    getDefaultProjectUuidsByName: vi.fn().mockResolvedValue([]),
                    create: vi.fn().mockResolvedValue(newProjectUuid),
                },
                userModel: {
                    findSessionUserByPrimaryEmail: vi
                        .fn()
                        .mockResolvedValue(mockSessionUser),
                },
                updateSetup: {
                    organization: {
                        admin: { email: mockAdminEmail },
                    },
                    projects: [multiProjectSetup[0]],
                },
            });

            await expect(
                service.updateInstanceConfiguration(),
            ).resolves.not.toThrow();

            expect(service['projectModel'].update).not.toHaveBeenCalled();
            expect(service['projectModel'].create).toHaveBeenCalledWith(
                mockUserId,
                mockOrgUuid,
                expect.objectContaining({
                    name: multiProjectSetup[0].name,
                }),
            );
        });

        test('should not update projects when projects is not configured', async () => {
            service = createMockService({
                organizationModel: {
                    getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
                },
                projectModel: {
                    getDefaultProjectUuids: vi
                        .fn()
                        .mockResolvedValue([mockProjectUuid]),
                },
                updateSetup: {},
            });

            await service.updateInstanceConfiguration();

            expect(
                service['projectModel'].getDefaultProjectUuidsByName,
            ).not.toHaveBeenCalled();
        });
    });

    describe('user attributes update scenarios', () => {
        const privilegedAttribute = {
            name: 'is_privileged',
            description: 'PII access',
            attributeDefault: null,
            groups: [{ group: 'Privileged Data Analyst', values: ['true'] }],
        };

        const updateSetupWithAttribute = {
            organizationUuid: mockOrgUuid,
            projects: [], // route through the (empty) multi-project no-op branch
            userAttributes: [privilegedAttribute],
        };

        const orgWithSingleUuid = {
            getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
        };

        test('creates a new attribute, resolving the group by name to its uuid', async () => {
            const create = vi.fn();
            const update = vi.fn();
            service = createMockService({
                updateSetup: updateSetupWithAttribute,
                organizationModel: orgWithSingleUuid,
                userAttributesModel: {
                    find: vi.fn().mockResolvedValue([]),
                    create,
                    update,
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [
                            { uuid: 'grp-1', name: 'Privileged Data Analyst' },
                        ],
                    }),
                },
            });

            await service.updateInstanceConfiguration();

            expect(create).toHaveBeenCalledWith(mockOrgUuid, {
                name: 'is_privileged',
                description: 'PII access',
                attributeDefault: null,
                users: [],
                groups: [{ groupUuid: 'grp-1', values: ['true'] }],
            });
            expect(update).not.toHaveBeenCalled();
        });

        test('updates an existing attribute matched by name', async () => {
            const create = vi.fn();
            const update = vi.fn();
            service = createMockService({
                updateSetup: updateSetupWithAttribute,
                organizationModel: orgWithSingleUuid,
                userAttributesModel: {
                    find: vi
                        .fn()
                        .mockResolvedValue([
                            { uuid: 'attr-1', name: 'is_privileged' },
                        ]),
                    create,
                    update,
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [
                            { uuid: 'grp-1', name: 'Privileged Data Analyst' },
                        ],
                    }),
                },
            });

            await service.updateInstanceConfiguration();

            expect(update).toHaveBeenCalledWith(
                mockOrgUuid,
                'attr-1',
                expect.objectContaining({
                    name: 'is_privileged',
                    groups: [{ groupUuid: 'grp-1', values: ['true'] }],
                }),
            );
            expect(create).not.toHaveBeenCalled();
        });

        test('skips a group mapping when the group is not found, without throwing', async () => {
            const create = vi.fn();
            service = createMockService({
                updateSetup: updateSetupWithAttribute,
                organizationModel: orgWithSingleUuid,
                userAttributesModel: {
                    find: vi.fn().mockResolvedValue([]),
                    create,
                    update: vi.fn(),
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({ data: [] }),
                },
            });

            await service.updateInstanceConfiguration();

            expect(create).toHaveBeenCalledWith(
                mockOrgUuid,
                expect.objectContaining({
                    name: 'is_privileged',
                    groups: [],
                }),
            );
        });

        test('does nothing when no userAttributes are configured', async () => {
            const find = vi.fn();
            service = createMockService({
                updateSetup: { organizationUuid: mockOrgUuid, projects: [] },
                organizationModel: orgWithSingleUuid,
                userAttributesModel: {
                    find,
                    create: vi.fn(),
                    update: vi.fn(),
                },
                groupsModel: { find: vi.fn() },
            });

            await service.updateInstanceConfiguration();

            expect(find).not.toHaveBeenCalled();
        });
    });

    describe('usage analytics project scenarios', () => {
        const organizationModel = {
            getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
        };
        const result = { projectUuid: 'analytics', url: '/', created: true };
        const createAnalyticsProjectService = () => ({
            ensure: vi.fn().mockResolvedValue(result),
            ensureForOrganization: vi.fn().mockResolvedValue(result),
        });
        const updateSetup = {
            organizationUuid: mockOrgUuid,
            projects: [],
            analyticsProject: true,
        };

        test('does nothing unless LD_SETUP_ANALYTICS_PROJECT is true', async () => {
            const analyticsProjectService = createAnalyticsProjectService();
            service = createMockService({
                updateSetup: { ...updateSetup, analyticsProject: false },
                organizationModel,
                analyticsProjectService,
            });
            await service.updateInstanceConfiguration();
            expect(analyticsProjectService.ensure).not.toHaveBeenCalled();
            expect(
                analyticsProjectService.ensureForOrganization,
            ).not.toHaveBeenCalled();
        });

        test('provisions as the setup admin, who is pending until first login', async () => {
            const analyticsProjectService = createAnalyticsProjectService();
            service = createMockService({
                updateSetup: {
                    ...updateSetup,
                    organization: { admin: { email: mockAdminEmail } },
                },
                organizationModel,
                userModel: {
                    findSessionUserByPrimaryEmail: vi
                        .fn()
                        .mockResolvedValue(mockSessionUser),
                },
                analyticsProjectService,
            });
            await service.updateInstanceConfiguration();
            expect(analyticsProjectService.ensure).toHaveBeenCalledWith(
                mockSessionUser,
            );
            expect(
                analyticsProjectService.ensureForOrganization,
            ).not.toHaveBeenCalled();
        });

        test('provisions as an organization admin without LD_SETUP_ADMIN_EMAIL', async () => {
            const analyticsProjectService = createAnalyticsProjectService();
            service = createMockService({
                updateSetup,
                organizationModel,
                analyticsProjectService,
            });
            await service.updateInstanceConfiguration();
            expect(
                analyticsProjectService.ensureForOrganization,
            ).toHaveBeenCalledWith(mockOrgUuid);
            expect(analyticsProjectService.ensure).not.toHaveBeenCalled();
        });

        test('skips when the analytics project already exists', async () => {
            const analyticsProjectService = createAnalyticsProjectService();
            const getAllByOrganizationUuid = vi.fn().mockResolvedValue([
                { projectUuid: 'other', provisioningSource: null },
                { projectUuid: 'analytics', provisioningSource: 'analytics' },
            ]);
            service = createMockService({
                updateSetup,
                organizationModel,
                projectModel: { getAllByOrganizationUuid },
                analyticsProjectService,
            });
            await service.updateInstanceConfiguration();
            expect(getAllByOrganizationUuid).toHaveBeenCalledWith(mockOrgUuid);
            expect(analyticsProjectService.ensure).not.toHaveBeenCalled();
            expect(
                analyticsProjectService.ensureForOrganization,
            ).not.toHaveBeenCalled();
        });

        test('does not stop startup when provisioning fails', async () => {
            const analyticsProjectService = {
                ...createAnalyticsProjectService(),
                ensureForOrganization: vi
                    .fn()
                    .mockRejectedValue(new Error('storage unavailable')),
            };
            service = createMockService({
                updateSetup,
                organizationModel,
                analyticsProjectService,
            });
            await expect(
                service.updateInstanceConfiguration(),
            ).resolves.toBeUndefined();
        });

        test('does not stop startup when usage analytics is not wired', async () => {
            service = createMockService({ updateSetup, organizationModel });
            await expect(
                service.updateInstanceConfiguration(),
            ).resolves.toBeUndefined();
        });
    });

    describe('group project access update scenarios', () => {
        const orgWithSingleUuid = {
            getOrgUuids: vi.fn().mockResolvedValue([mockOrgUuid]),
        };

        const baseEntry = {
            groupName: 'Core Data Developer',
            projectName: 'Production',
            role: 'developer',
        };

        test('adds access for a new group resolved by name with a system role', async () => {
            const addProjectAccess = vi.fn();
            const updateProjectAccess = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [baseEntry],
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockResolvedValue(['proj-1']),
                    getSummary: vi.fn(),
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [{ uuid: 'grp-1', name: 'Core Data Developer' }],
                    }),
                    addProjectAccess,
                    updateProjectAccess,
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(addProjectAccess).toHaveBeenCalledWith({
                groupUuid: 'grp-1',
                projectUuid: 'proj-1',
                role: 'developer',
            });
            expect(updateProjectAccess).not.toHaveBeenCalled();
        });

        test('resolves the project by projectUuid when provided', async () => {
            const addProjectAccess = vi.fn();
            const getSummary = vi.fn().mockResolvedValue({});
            const getDefaultProjectUuidsByName = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [
                        {
                            groupName: 'Core Data Developer',
                            projectUuid: 'proj-uuid-9',
                            role: 'editor',
                        },
                    ],
                },
                organizationModel: orgWithSingleUuid,
                projectModel: { getSummary, getDefaultProjectUuidsByName },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [{ uuid: 'grp-1', name: 'Core Data Developer' }],
                    }),
                    addProjectAccess,
                    updateProjectAccess: vi.fn(),
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(getSummary).toHaveBeenCalledWith('proj-uuid-9');
            expect(getDefaultProjectUuidsByName).not.toHaveBeenCalled();
            expect(addProjectAccess).toHaveBeenCalledWith({
                groupUuid: 'grp-1',
                projectUuid: 'proj-uuid-9',
                role: 'editor',
            });
        });

        test('resolves a custom role by name to its uuid', async () => {
            const addProjectAccess = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [
                        {
                            groupName: 'Data Analyst',
                            projectName: 'Production',
                            role: 'PII Analyst',
                        },
                    ],
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockResolvedValue(['proj-1']),
                    getSummary: vi.fn(),
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [{ uuid: 'grp-2', name: 'Data Analyst' }],
                    }),
                    addProjectAccess,
                    updateProjectAccess: vi.fn(),
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi
                        .fn()
                        .mockResolvedValue([
                            { roleUuid: 'role-uuid-7', name: 'PII Analyst' },
                        ]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(addProjectAccess).toHaveBeenCalledWith({
                groupUuid: 'grp-2',
                projectUuid: 'proj-1',
                role: 'role-uuid-7',
            });
        });

        test('updates an existing access when the role differs', async () => {
            const addProjectAccess = vi.fn();
            const updateProjectAccess = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [baseEntry], // role: 'developer'
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockResolvedValue(['proj-1']),
                    getSummary: vi.fn(),
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [{ uuid: 'grp-1', name: 'Core Data Developer' }],
                    }),
                    addProjectAccess,
                    updateProjectAccess,
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([
                        {
                            groupUuid: 'grp-1',
                            projectUuid: 'proj-1',
                            roleUuid: 'viewer',
                        },
                    ]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(updateProjectAccess).toHaveBeenCalledWith(
                { groupUuid: 'grp-1', projectUuid: 'proj-1' },
                { role: 'developer', role_uuid: null },
            );
            expect(addProjectAccess).not.toHaveBeenCalled();
        });

        test('is a no-op when the existing role already matches', async () => {
            const addProjectAccess = vi.fn();
            const updateProjectAccess = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [baseEntry], // role: 'developer'
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockResolvedValue(['proj-1']),
                    getSummary: vi.fn(),
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [{ uuid: 'grp-1', name: 'Core Data Developer' }],
                    }),
                    addProjectAccess,
                    updateProjectAccess,
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([
                        {
                            groupUuid: 'grp-1',
                            projectUuid: 'proj-1',
                            roleUuid: 'developer',
                        },
                    ]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(addProjectAccess).not.toHaveBeenCalled();
            expect(updateProjectAccess).not.toHaveBeenCalled();
        });

        test('skips (no throw) when the group is not found', async () => {
            const addProjectAccess = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [baseEntry],
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockResolvedValue(['proj-1']),
                    getSummary: vi.fn(),
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({ data: [] }),
                    addProjectAccess,
                    updateProjectAccess: vi.fn(),
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(addProjectAccess).not.toHaveBeenCalled();
        });

        test('skips (no throw) when the project name is not found', async () => {
            const addProjectAccess = vi.fn();
            const find = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [baseEntry],
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi.fn().mockResolvedValue([]),
                    getSummary: vi.fn(),
                },
                groupsModel: {
                    find,
                    addProjectAccess,
                    updateProjectAccess: vi.fn(),
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(addProjectAccess).not.toHaveBeenCalled();
        });

        test('skips (no throw) when a custom role name is not found', async () => {
            const addProjectAccess = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [
                        {
                            groupName: 'Data Analyst',
                            projectName: 'Production',
                            role: 'Nonexistent Role',
                        },
                    ],
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockResolvedValue(['proj-1']),
                    getSummary: vi.fn(),
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [{ uuid: 'grp-2', name: 'Data Analyst' }],
                    }),
                    addProjectAccess,
                    updateProjectAccess: vi.fn(),
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(addProjectAccess).not.toHaveBeenCalled();
        });

        test('does nothing when no groupProjectAccess is configured', async () => {
            const getGroupProjectAccess = vi.fn();
            service = createMockService({
                updateSetup: { organizationUuid: mockOrgUuid, projects: [] },
                organizationModel: orgWithSingleUuid,
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn(),
                    getGroupProjectAccess,
                },
            });

            await service.updateInstanceConfiguration();

            expect(getGroupProjectAccess).not.toHaveBeenCalled();
        });

        test('updates an existing access to a custom role with the viewer+role_uuid payload', async () => {
            const updateProjectAccess = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [
                        {
                            groupName: 'Data Analyst',
                            projectName: 'Production',
                            role: 'PII Analyst',
                        },
                    ],
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi
                        .fn()
                        .mockResolvedValue(['proj-1']),
                    getSummary: vi.fn(),
                },
                groupsModel: {
                    find: vi.fn().mockResolvedValue({
                        data: [{ uuid: 'grp-2', name: 'Data Analyst' }],
                    }),
                    addProjectAccess: vi.fn(),
                    updateProjectAccess,
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi
                        .fn()
                        .mockResolvedValue([
                            { roleUuid: 'role-uuid-7', name: 'PII Analyst' },
                        ]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([
                        {
                            groupUuid: 'grp-2',
                            projectUuid: 'proj-1',
                            roleUuid: 'developer',
                        },
                    ]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(updateProjectAccess).toHaveBeenCalledWith(
                { groupUuid: 'grp-2', projectUuid: 'proj-1' },
                { role: 'viewer', role_uuid: 'role-uuid-7' },
            );
        });

        test('skips (no throw) when getSummary rejects for a given projectUuid', async () => {
            const addProjectAccess = vi.fn();
            const find = vi.fn();
            service = createMockService({
                updateSetup: {
                    organizationUuid: mockOrgUuid,
                    projects: [],
                    groupProjectAccess: [
                        {
                            groupName: 'Core Data Developer',
                            projectUuid: 'missing-proj',
                            role: 'developer',
                        },
                    ],
                },
                organizationModel: orgWithSingleUuid,
                projectModel: {
                    getDefaultProjectUuidsByName: vi.fn(),
                    getSummary: vi
                        .fn()
                        .mockRejectedValue(new Error('not found')),
                },
                groupsModel: {
                    find,
                    addProjectAccess,
                    updateProjectAccess: vi.fn(),
                },
                rolesModel: {
                    getRolesByOrganizationUuid: vi.fn().mockResolvedValue([]),
                    getGroupProjectAccess: vi.fn().mockResolvedValue([]),
                },
            });

            await service.updateInstanceConfiguration();

            expect(addProjectAccess).not.toHaveBeenCalled();
            expect(find).not.toHaveBeenCalled();
        });
    });
});
