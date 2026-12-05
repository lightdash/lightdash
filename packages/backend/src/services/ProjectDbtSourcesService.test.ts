import { Ability } from '@casl/ability';
import {
    AlreadyExistsError,
    DbtProjectType,
    EMPTY_WAREHOUSE_LOCATION,
    FeatureFlags,
    ForbiddenError,
    LightdashMode,
    NotFoundError,
    ParameterError,
    PossibleAbilities,
    SessionUser,
    UnexpectedServerError,
    WarehouseTypes,
    type DbtProjectConfig,
} from '@lightdash/common';
import { fromSession } from '../auth/account/account';
import { buildAccount, defaultSessionUser } from '../auth/account/account.mock';
import { type LightdashConfig } from '../config/parseConfig';
import { GITHUB_APP_NOT_INSTALLED_MESSAGE } from '../projectAdapters/githubAuthorization';
import { ProjectDbtSourcesService } from './ProjectDbtSourcesService';
import { warehouseConnectionCredentials } from './WarehouseConnectionService/warehouseConnectionFixtures.mock';

const projectUuid = '11111111-1111-4111-8111-111111111111';
const otherProjectUuid = '99999999-9999-4999-8999-999999999999';
const sourceUuid = '22222222-2222-4222-8222-222222222222';
const primarySourceUuid = '33333333-3333-4333-8333-333333333333';

const adminSessionUser: SessionUser = {
    ...defaultSessionUser,
    ability: new Ability<PossibleAbilities>([
        { subject: 'Project', action: ['view', 'update', 'manage'] },
    ]),
};
const adminAccount = fromSession(adminSessionUser, 'session-cookie');
const viewerAccount = fromSession(
    {
        ...adminSessionUser,
        ability: new Ability<PossibleAbilities>([
            { subject: 'Project', action: 'view' },
        ]),
    },
    'session-cookie',
);

// buildAccount() defaults to a developer-level ability: `update`/`view` on
// Project but NOT `manage` — additional dbt source mutations require `manage`.
const developerAccount = buildAccount();

const githubConnection = {
    type: DbtProjectType.GITHUB,
    authorization_method: 'installation_id',
    repository: 'acme/jaffle',
    branch: 'main',
    project_sub_path: '/dbt',
    installation_id: '123',
} as const;

const primaryDbtConnection = {
    type: DbtProjectType.GITHUB,
    authorization_method: 'installation_id',
    repository: 'acme/primary',
    branch: 'main',
    project_sub_path: '/dbt',
    installation_id: '456',
} as const;

const sourceWriteTransaction = { isTransaction: true } as const;

const projectModel = {
    getSummary: vi.fn(async (uuid: string) => ({
        organizationUuid: 'org-uuid',
        projectUuid: uuid,
        name: 'Test project',
    })),
    get: vi.fn(async (uuid: string) => ({
        projectUuid: uuid,
        dbtConnection: primaryDbtConnection,
    })),
    getWarehouseConnectionForBinding: vi.fn(),
    getDbtSourceIdentity: vi.fn(async () => ({
        dbtSourceUuid: primarySourceUuid,
        dbtSourceName: 'dbt_project',
    })),
    updateDbtSourceName: vi.fn(async () => undefined),
    removeDbtSourceAndItsExplores: vi.fn(async () => undefined),
    hasPrimaryExploreNameAllocations: vi.fn(async () => false),
    countCachedExploresForDbtSource: vi.fn(async () => 0),
    getDbtConnectionType: vi.fn(
        async (uuid: string) =>
            (await projectModel.get(uuid)).dbtConnection.type,
    ),
    runInDbtSourceWriteLock: vi.fn(
        async (
            _projectUuid: string,
            writes: (trx: typeof sourceWriteTransaction) => Promise<unknown>,
        ) => writes(sourceWriteTransaction),
    ),
};

const projectDbtSourcesModel = {
    getSources: vi.fn(async () => []),
    hasSources: vi.fn(async () => false),
    getSourcesWithBindings: vi.fn(),
    getSource: vi.fn(),
    createSource: vi.fn(),
    updateSource: vi.fn(),
    deleteSource: vi.fn(),
};

const githubAppInstallationsModel = {
    findInstallationId: vi.fn(
        async (): Promise<string | undefined> => undefined,
    ),
};

const mixedWarehouseConnections = { enabled: false };
const individualDbtSourceCompile = { enabled: false };
const featureFlagService = {
    get: vi.fn(async ({ featureFlagId }: { featureFlagId: string }) => ({
        id: featureFlagId,
        enabled:
            (featureFlagId === FeatureFlags.MixedWarehouseConnections &&
                mixedWarehouseConnections.enabled) ||
            (featureFlagId === FeatureFlags.IndividualDbtSourceCompile &&
                individualDbtSourceCompile.enabled),
    })),
};
const analytics = { track: vi.fn() };
const schedulerClient = {
    generateValidation: vi.fn(async () => 'validation-job'),
    indexCatalog: vi.fn(async () => 'catalog-job'),
};
const getSchedulerClient = vi.fn(() => schedulerClient);

const getService = (lightdashConfig: Partial<LightdashConfig> = {}) =>
    new ProjectDbtSourcesService({
        lightdashConfig: lightdashConfig as LightdashConfig,
        analytics: analytics as never,
        projectModel: projectModel as never,
        projectDbtSourcesModel: projectDbtSourcesModel as never,
        githubAppInstallationsModel: githubAppInstallationsModel as never,
        featureFlagService,
        getSchedulerClient,
    });

describe('ProjectDbtSourcesService', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mixedWarehouseConnections.enabled = false;
        individualDbtSourceCompile.enabled = false;
        projectModel.getSummary.mockResolvedValue({
            organizationUuid: 'org-uuid',
            projectUuid,
            name: 'Test project',
        } as never);
        projectModel.get.mockResolvedValue({
            projectUuid,
            dbtConnection: primaryDbtConnection,
        } as never);
        projectModel.getDbtSourceIdentity.mockResolvedValue({
            dbtSourceUuid: primarySourceUuid,
            dbtSourceName: 'dbt_project',
        });
        projectModel.hasPrimaryExploreNameAllocations.mockResolvedValue(false);
        projectDbtSourcesModel.getSources.mockResolvedValue([]);
        projectDbtSourcesModel.hasSources.mockResolvedValue(false);
        projectDbtSourcesModel.getSourcesWithBindings.mockResolvedValue([]);
        projectModel.getWarehouseConnectionForBinding.mockResolvedValue(
            warehouseConnectionCredentials[WarehouseTypes.BIGQUERY],
        );
        // By default the org has no GitHub App installation.
        githubAppInstallationsModel.findInstallationId.mockResolvedValue(
            undefined,
        );
    });

    describe('getProjectDbtSources', () => {
        it('synthesises the primary source with its persistent identity and precedence 0', async () => {
            const service = getService();

            const sources = await service.getProjectDbtSources(
                adminAccount,
                projectUuid,
            );

            expect(sources[0]).toMatchObject({
                projectDbtSourceUuid: primarySourceUuid,
                name: 'dbt_project',
                isPrimary: true,
                precedence: 0,
                type: DbtProjectType.GITHUB,
                repository: 'acme/primary',
            });
        });

        it("reports the primary source's location from the project warehouse", async () => {
            projectModel.get.mockResolvedValue({
                projectUuid,
                dbtConnection: primaryDbtConnection,
                warehouseConnection: {
                    type: WarehouseTypes.BIGQUERY,
                    project: 'primary-gcp-project',
                    dataset: 'prod',
                },
            } as never);
            const service = getService();

            const sources = await service.getProjectDbtSources(
                adminAccount,
                projectUuid,
            );

            expect(sources[0].warehouseLocation).toEqual({
                database: 'primary-gcp-project',
                schema: 'prod',
            });
        });

        it('allows a developer (view-only) account to list sources', async () => {
            const service = getService();

            await expect(
                service.getProjectDbtSources(developerAccount, projectUuid),
            ).resolves.toBeDefined();
        });

        it('does not fail the whole list when one source has a credential error', async () => {
            projectDbtSourcesModel.getSources.mockResolvedValue([
                {
                    projectDbtSourceUuid: sourceUuid,
                    name: 'broken-source',
                    isPrimary: false,
                    precedence: 1,
                    dbtConnection: null,
                    hasCredentialError: true,
                } as never,
                {
                    projectDbtSourceUuid:
                        '33333333-3333-4333-8333-333333333333',
                    name: 'healthy-source',
                    isPrimary: false,
                    precedence: 2,
                    dbtConnection: githubConnection,
                    hasCredentialError: false,
                } as never,
            ]);
            const service = getService();

            const sources = await service.getProjectDbtSources(
                adminAccount,
                projectUuid,
            );

            expect(sources).toHaveLength(3); // primary + broken + healthy
            const broken = sources.find((s) => s.name === 'broken-source');
            expect(broken).toMatchObject({
                hasCredentialError: true,
                repository: null,
            });
            const healthy = sources.find((s) => s.name === 'healthy-source');
            expect(healthy).toMatchObject({
                hasCredentialError: false,
                repository: 'acme/jaffle',
            });
        });

        it('reports the format of each git source', async () => {
            projectDbtSourcesModel.getSources.mockResolvedValue([
                {
                    projectDbtSourceUuid: sourceUuid,
                    projectUuid,
                    name: 'yaml-source',
                    isPrimary: false,
                    precedence: 1,
                    dbtConnection: {
                        ...githubConnection,
                        semanticLayer: 'lightdash',
                    },
                    hasCredentialError: false,
                } as never,
                {
                    projectDbtSourceUuid: 'broken-uuid',
                    projectUuid,
                    name: 'broken-source',
                    isPrimary: false,
                    precedence: 2,
                    dbtConnection: null,
                    hasCredentialError: true,
                } as never,
            ]);
            const service = getService();

            const sources = await service.getProjectDbtSources(
                adminAccount,
                projectUuid,
            );

            expect(sources.map((source) => source.semanticLayer)).toEqual([
                'dbt',
                'lightdash',
                undefined,
            ]);
        });
    });

    describe('createProjectDbtSource', () => {
        it('rejects the primary source name', async () => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'dbt_project',
                    dbtConnection: githubConnection as never,
                }),
            ).rejects.toThrow(AlreadyExistsError);

            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it.each([
            ['my source!', 'Use only letters, numbers, and underscores'],
            ['a'.repeat(300), 'Name must be 64 characters or fewer'],
            ['sales__orders', 'Name cannot contain "__"'],
        ])('rejects invalid source name %s', async (name, message) => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name,
                    dbtConnection: githubConnection as never,
                }),
            ).rejects.toThrow(message);

            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it('rejects unsafe dbt environment variables', async () => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'unsafe_source',
                    dbtConnection: {
                        ...githubConnection,
                        environment: [
                            {
                                key: 'GIT_SSH_COMMAND',
                                value: 'echo unsafe',
                            },
                        ],
                    } as never,
                }),
            ).rejects.toThrow(/GIT_SSH_COMMAND/);

            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it('rejects non-GitHub connection types', async () => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'gitlab_source',
                    dbtConnection: { type: DbtProjectType.GITLAB } as never,
                }),
            ).rejects.toThrow(ParameterError);

            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it('refuses a manifest source when mixed warehouse connections are off', async () => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'trino_models',
                    dbtConnection: {
                        type: DbtProjectType.MANIFEST,
                        manifest: '{}',
                        hideRefreshButton: false,
                    } as never,
                }),
            ).rejects.toThrow(
                'Additional dbt sources currently support GitHub and Bitbucket connections only',
            );
            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it('creates a manifest source when mixed warehouse connections are on', async () => {
            mixedWarehouseConnections.enabled = true;
            projectDbtSourcesModel.getSources.mockResolvedValue([]);
            projectDbtSourcesModel.createSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'trino_models',
                isPrimary: false,
                precedence: 1,
                dbtConnection: {
                    type: DbtProjectType.MANIFEST,
                    manifest: '{}',
                    hideRefreshButton: false,
                },
            } as never);
            const service = getService();

            const created = await service.createProjectDbtSource(
                adminAccount,
                projectUuid,
                {
                    name: 'trino_models',
                    dbtConnection: {
                        type: DbtProjectType.MANIFEST,
                        manifest: '{}',
                        hideRefreshButton: false,
                    } as never,
                },
            );

            expect(created.name).toBe('trino_models');
            expect(featureFlagService.get).toHaveBeenCalledWith(
                expect.objectContaining({
                    featureFlagId: FeatureFlags.MixedWarehouseConnections,
                }),
            );
        });

        it('still refuses other non-GitHub sources when mixed warehouse connections are on', async () => {
            mixedWarehouseConnections.enabled = true;
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'gitlab_models',
                    dbtConnection: {
                        type: DbtProjectType.GITLAB,
                        repository: 'acme/models',
                        branch: 'main',
                        project_sub_path: '/',
                    } as never,
                }),
            ).rejects.toThrow(
                'Additional dbt sources currently support GitHub and Bitbucket connections only',
            );
        });

        it('creates a GitHub source at precedence = max(existing) + 1', async () => {
            projectDbtSourcesModel.getSources.mockResolvedValue([
                { precedence: 1 } as never,
                { precedence: 3 } as never,
            ]);
            projectDbtSourcesModel.createSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'Analytics_2',
                isPrimary: false,
                precedence: 4,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            const created = await service.createProjectDbtSource(
                adminAccount,
                projectUuid,
                {
                    name: 'Analytics_2',
                    dbtConnection: githubConnection as never,
                },
            );

            expect(projectDbtSourcesModel.createSource).toHaveBeenCalledWith(
                projectUuid,
                expect.objectContaining({ isPrimary: false, precedence: 4 }),
                sourceWriteTransaction,
            );
            expect(created.precedence).toBe(4);
            expect(created.name).toBe('Analytics_2');
        });

        it('fills the org installation id into an OAuth source created with an empty one', async () => {
            githubAppInstallationsModel.findInstallationId.mockResolvedValue(
                '999',
            );
            projectDbtSourcesModel.createSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'Analytics_2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            await service.createProjectDbtSource(adminAccount, projectUuid, {
                name: 'Analytics_2',
                dbtConnection: {
                    ...githubConnection,
                    installation_id: '',
                } as never,
            });

            expect(
                githubAppInstallationsModel.findInstallationId,
            ).toHaveBeenCalledWith('org-uuid', undefined);
            expect(projectDbtSourcesModel.createSource).toHaveBeenCalledWith(
                projectUuid,
                expect.objectContaining({
                    dbtConnection: expect.objectContaining({
                        installation_id: '999',
                    }),
                }),
                sourceWriteTransaction,
            );
        });

        it('rejects an OAuth source when the org has no GitHub App installation', async () => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'Analytics_2',
                    dbtConnection: {
                        ...githubConnection,
                        installation_id: '',
                    } as never,
                }),
            ).rejects.toThrow(GITHUB_APP_NOT_INSTALLED_MESSAGE);

            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it("replaces a submitted installation id with the org's current one", async () => {
            githubAppInstallationsModel.findInstallationId.mockResolvedValue(
                '999',
            );
            projectDbtSourcesModel.createSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'Analytics_2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            // githubConnection carries installation_id '123'.
            await service.createProjectDbtSource(adminAccount, projectUuid, {
                name: 'Analytics_2',
                dbtConnection: githubConnection as never,
            });

            expect(projectDbtSourcesModel.createSource).toHaveBeenCalledWith(
                projectUuid,
                expect.objectContaining({
                    dbtConnection: expect.objectContaining({
                        installation_id: '999',
                    }),
                }),
                sourceWriteTransaction,
            );
        });

        it('saves a personal access token source unchanged without looking up an installation', async () => {
            const patConnection = {
                type: DbtProjectType.GITHUB,
                authorization_method: 'personal_access_token',
                personal_access_token: `ghp_${'a'.repeat(36)}`,
                repository: 'acme/jaffle',
                branch: 'main',
                project_sub_path: '/dbt',
            };
            projectDbtSourcesModel.createSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'Analytics_2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: patConnection,
            } as never);
            const service = getService();

            await service.createProjectDbtSource(adminAccount, projectUuid, {
                name: 'Analytics_2',
                dbtConnection: patConnection as never,
            });

            expect(
                githubAppInstallationsModel.findInstallationId,
            ).not.toHaveBeenCalled();
            expect(projectDbtSourcesModel.createSource).toHaveBeenCalledWith(
                projectUuid,
                expect.objectContaining({ dbtConnection: patConnection }),
                sourceWriteTransaction,
            );
        });

        it("saves the source's own warehouse location", async () => {
            projectDbtSourcesModel.createSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'jaffle_2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: githubConnection,
                warehouseLocation: {
                    database: 'source-gcp-project',
                    schema: 'source_dataset',
                },
            } as never);
            const service = getService();

            await service.createProjectDbtSource(adminAccount, projectUuid, {
                name: 'jaffle_2',
                dbtConnection: githubConnection as never,
                warehouseLocation: {
                    database: 'source-gcp-project',
                    schema: 'source_dataset',
                },
            });

            expect(projectDbtSourcesModel.createSource).toHaveBeenCalledWith(
                projectUuid,
                expect.objectContaining({
                    warehouseLocation: {
                        database: 'source-gcp-project',
                        schema: 'source_dataset',
                    },
                }),
                sourceWriteTransaction,
            );
        });

        it('inherits the project location when the source sets none', async () => {
            projectDbtSourcesModel.createSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'jaffle_2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: githubConnection,
                warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
            } as never);
            const service = getService();

            await service.createProjectDbtSource(adminAccount, projectUuid, {
                name: 'jaffle_2',
                dbtConnection: githubConnection as never,
            });

            expect(projectDbtSourcesModel.createSource).toHaveBeenCalledWith(
                projectUuid,
                expect.objectContaining({
                    warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
                }),
                sourceWriteTransaction,
            );
        });

        it('stores a blank location as inherit rather than as an override', async () => {
            projectDbtSourcesModel.createSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'jaffle_2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: githubConnection,
                warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
            } as never);
            const service = getService();

            await service.createProjectDbtSource(adminAccount, projectUuid, {
                name: 'jaffle_2',
                dbtConnection: githubConnection as never,
                warehouseLocation: { database: '', schema: '  ' },
            });

            expect(projectDbtSourcesModel.createSource).toHaveBeenCalledWith(
                projectUuid,
                expect.objectContaining({
                    warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
                }),
                sourceWriteTransaction,
            );
        });

        it('rejects a database on a warehouse whose tables have none', async () => {
            projectModel.getWarehouseConnectionForBinding.mockResolvedValue(
                warehouseConnectionCredentials[WarehouseTypes.CLICKHOUSE],
            );
            projectModel.get.mockResolvedValue({
                projectUuid,
                dbtConnection: primaryDbtConnection,
                warehouseConnection: {
                    type: WarehouseTypes.CLICKHOUSE,
                    schema: 'primary_schema',
                },
            } as never);
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'jaffle-2',
                    dbtConnection: githubConnection as never,
                    warehouseLocation: {
                        database: 'source-database',
                        schema: null,
                    },
                }),
            ).rejects.toThrow(ParameterError);

            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it('rejects a developer (no manage permission) with ForbiddenError', async () => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(developerAccount, projectUuid, {
                    name: 'jaffle-2',
                    dbtConnection: githubConnection as never,
                }),
            ).rejects.toThrow(ForbiddenError);

            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });
    });

    describe('updateProjectDbtSource', () => {
        it('renames the primary source through its stable source uuid', async () => {
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    primarySourceUuid,
                    { name: 'core_analytics' },
                ),
            ).resolves.toMatchObject({
                projectDbtSourceUuid: primarySourceUuid,
                name: 'core_analytics',
                isPrimary: true,
            });

            expect(projectModel.updateDbtSourceName).toHaveBeenCalledWith(
                projectUuid,
                'core_analytics',
                sourceWriteTransaction,
            );
            expect(projectDbtSourcesModel.getSource).not.toHaveBeenCalled();
        });

        it('rejects a warehouse location on the primary source', async () => {
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    primarySourceUuid,
                    {
                        name: 'core_analytics',
                        warehouseLocation: {
                            database: 'analytics',
                            schema: 'core',
                        },
                    },
                ),
            ).rejects.toThrow(ParameterError);

            expect(projectModel.updateDbtSourceName).not.toHaveBeenCalled();
        });

        it('rejects the primary source name', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    { name: 'dbt_project' },
                ),
            ).rejects.toThrow(AlreadyExistsError);

            expect(projectDbtSourcesModel.updateSource).not.toHaveBeenCalled();
        });

        it.each([
            ['my source!', 'Use only letters, numbers, and underscores'],
            ['a'.repeat(300), 'Name must be 64 characters or fewer'],
            ['sales__orders', 'Name cannot contain "__"'],
        ])('rejects invalid source name %s', async (name, message) => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    { name },
                ),
            ).rejects.toThrow(message);

            expect(projectDbtSourcesModel.updateSource).not.toHaveBeenCalled();
        });

        it('rejects unsafe dbt environment variables', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    {
                        dbtConnection: {
                            ...githubConnection,
                            environment: [
                                {
                                    key: 'GIT_CONFIG_COUNT',
                                    value: '1',
                                },
                            ],
                        } as never,
                    },
                ),
            ).rejects.toThrow(/GIT_CONFIG_COUNT/);

            expect(projectDbtSourcesModel.updateSource).not.toHaveBeenCalled();
        });

        it('rejects non-GitHub connection types on update, matching create', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    { dbtConnection: { type: DbtProjectType.GITLAB } as never },
                ),
            ).rejects.toThrow(ParameterError);

            expect(projectDbtSourcesModel.updateSource).not.toHaveBeenCalled();
        });

        it("updates the source's warehouse location", async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                dbtConnection: githubConnection,
                warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
            } as never);
            projectDbtSourcesModel.updateSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'jaffle-2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: githubConnection,
                warehouseLocation: {
                    database: null,
                    schema: 'source_dataset',
                },
            } as never);
            const service = getService();

            await service.updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                {
                    warehouseLocation: {
                        database: null,
                        schema: 'source_dataset',
                    },
                },
            );

            expect(projectDbtSourcesModel.updateSource).toHaveBeenCalledWith(
                sourceUuid,
                expect.objectContaining({
                    warehouseLocation: {
                        database: null,
                        schema: 'source_dataset',
                    },
                }),
                sourceWriteTransaction,
            );
        });

        it('validates a source location against its bound Trino connection', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                dbtConnection: githubConnection,
            } as never);
            projectDbtSourcesModel.getSourcesWithBindings.mockResolvedValue([
                {
                    projectDbtSourceUuid: sourceUuid,
                    warehouseConnectionUuid: 'trino-extra',
                },
            ]);
            projectDbtSourcesModel.updateSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'source',
                isPrimary: false,
                precedence: 1,
                dbtConnection: githubConnection,
            } as never);
            projectModel.getWarehouseConnectionForBinding.mockResolvedValue(
                warehouseConnectionCredentials[WarehouseTypes.TRINO],
            );
            await getService().updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                {
                    warehouseLocation: {
                        database: 'catalog',
                        schema: 'public',
                    },
                },
            );
            expect(
                projectModel.getWarehouseConnectionForBinding,
            ).toHaveBeenCalledWith(projectUuid, {
                kind: 'connection',
                warehouseConnectionUuid: 'trino-extra',
            });
            expect(projectDbtSourcesModel.updateSource).toHaveBeenCalled();
        });

        it('rejects an invalid GitHub token before updating the source', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    {
                        dbtConnection: {
                            ...githubConnection,
                            authorization_method: 'personal_access_token',
                            personal_access_token: 'invalid',
                        } as never,
                    },
                ),
            ).rejects.toThrow(
                'GitHub token should start with "github_pat_", "ghp_", "gho_", "ghs_", or "ghu_"',
            );

            expect(projectDbtSourcesModel.updateSource).not.toHaveBeenCalled();
        });

        const storedPatSource = {
            projectDbtSourceUuid: sourceUuid,
            projectUuid,
            dbtConnection: {
                type: DbtProjectType.GITHUB,
                authorization_method: 'personal_access_token',
                personal_access_token: 'ghp_saved',
                repository: 'acme/jaffle',
                branch: 'main',
                project_sub_path: '/dbt',
            },
        };

        it('rejects switching a source to OAuth when the org has no GitHub App installation', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue(
                storedPatSource as never,
            );
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    {
                        dbtConnection: {
                            ...githubConnection,
                            installation_id: '',
                        } as never,
                    },
                ),
            ).rejects.toThrow(GITHUB_APP_NOT_INSTALLED_MESSAGE);

            expect(projectDbtSourcesModel.updateSource).not.toHaveBeenCalled();
        });

        it('fills the org installation id when a source is switched to OAuth', async () => {
            githubAppInstallationsModel.findInstallationId.mockResolvedValue(
                '999',
            );
            projectDbtSourcesModel.getSource.mockResolvedValue(
                storedPatSource as never,
            );
            projectDbtSourcesModel.updateSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'jaffle-2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            await service.updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                {
                    dbtConnection: {
                        ...githubConnection,
                        installation_id: '',
                    } as never,
                },
            );

            expect(projectDbtSourcesModel.updateSource).toHaveBeenCalledWith(
                sourceUuid,
                expect.objectContaining({
                    dbtConnection: expect.objectContaining({
                        installation_id: '999',
                    }),
                }),
                sourceWriteTransaction,
            );
            // The stored PAT is not carried into the OAuth connection.
            expect(projectDbtSourcesModel.updateSource).toHaveBeenCalledWith(
                sourceUuid,
                expect.objectContaining({
                    dbtConnection: expect.not.objectContaining({
                        personal_access_token: expect.anything(),
                    }),
                }),
                sourceWriteTransaction,
            );
        });

        it('keeps the empty token of a public repository when the edit form sends the connection without it', async () => {
            const publicRepositorySource = {
                type: DbtProjectType.GITHUB,
                authorization_method: 'personal_access_token',
                personal_access_token: '',
                repository: 'acme/jaffle',
                branch: 'main',
                project_sub_path: '/dbt',
            } as const;
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                dbtConnection: publicRepositorySource,
            } as never);
            projectDbtSourcesModel.updateSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                name: 'jaffle',
                isPrimary: false,
                precedence: 1,
                dbtConnection: publicRepositorySource,
            } as never);
            const { personal_access_token: _token, ...strippedConnection } =
                publicRepositorySource;

            await getService().updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                {
                    dbtConnection: {
                        ...strippedConnection,
                        semanticLayer: 'lightdash',
                        project_sub_path: '/lightdash-yaml',
                    } as never,
                },
            );

            expect(projectDbtSourcesModel.updateSource).toHaveBeenCalledWith(
                sourceUuid,
                expect.objectContaining({
                    dbtConnection: expect.objectContaining({
                        semanticLayer: 'lightdash',
                        project_sub_path: '/lightdash-yaml',
                        personal_access_token: '',
                    }),
                }),
                sourceWriteTransaction,
            );
        });

        it('rejects a source uuid that belongs to a different project', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid: otherProjectUuid,
                dbtConnection: githubConnection,
            } as never);
            const service = getService();

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    { name: 'renamed' },
                ),
            ).rejects.toThrow(ForbiddenError);
        });
    });

    describe('getProjectDbtSource (credential stripping)', () => {
        const sourceWithEnvironment = {
            projectDbtSourceUuid: sourceUuid,
            projectUuid,
            name: 'jaffle-2',
            isPrimary: false,
            precedence: 1,
            dbtConnection: {
                type: DbtProjectType.GITHUB,
                authorization_method: 'installation_id',
                installation_id: '123',
                repository: 'acme/jaffle-2',
                branch: 'main',
                project_sub_path: '/dbt',
                environment: [
                    {
                        key: 'DBT_ENV_SECRET_PASSWORD',
                        value: 'super-secret',
                    },
                ],
            },
        } as never;

        it('strips sensitive credential fields from the returned connection', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                name: 'jaffle-2',
                isPrimary: false,
                precedence: 1,
                dbtConnection: {
                    type: DbtProjectType.GITHUB,
                    authorization_method: 'personal_access_token',
                    personal_access_token: 'super-secret-token',
                    repository: 'acme/jaffle-2',
                    branch: 'main',
                    project_sub_path: '/dbt',
                },
            } as never);
            const service = getService();

            const result = await service.getProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
            );

            expect(result.dbtConnection).not.toHaveProperty(
                'personal_access_token',
            );
            expect(result.dbtConnection).toMatchObject({
                repository: 'acme/jaffle-2',
            });
        });

        it('does not expose dbt environment variables to project viewers', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue(
                sourceWithEnvironment,
            );
            const service = getService();

            const result = await service.getProjectDbtSource(
                viewerAccount,
                projectUuid,
                sourceUuid,
            );

            expect(result.dbtConnection).not.toHaveProperty('environment');
        });

        it('returns dbt environment variables to users who can manage the project', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue(
                sourceWithEnvironment,
            );
            const service = getService();

            const result = await service.getProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
            );

            expect(result.dbtConnection).toHaveProperty('environment', [
                { key: 'DBT_ENV_SECRET_PASSWORD', value: 'super-secret' },
            ]);
        });

        it('fails clearly, naming the source, when its credentials cannot be decrypted', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
                name: 'broken-source',
                isPrimary: false,
                precedence: 1,
                dbtConnection: null,
                hasCredentialError: true,
            } as never);
            const service = getService();

            await expect(
                service.getProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                ),
            ).rejects.toThrow(UnexpectedServerError);
            await expect(
                service.getProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                ),
            ).rejects.toThrow(/broken-source/);
        });
    });

    describe('Bitbucket sources', () => {
        const bitbucketConnection = {
            type: DbtProjectType.BITBUCKET,
            username: 'analytics-bot',
            personal_access_token: 'bitbucket-api-token',
            repository: 'acme/marketing-dbt',
            branch: 'main',
            project_sub_path: '/',
        } as const;

        const storedBitbucketSource = {
            projectDbtSourceUuid: sourceUuid,
            projectUuid,
            name: 'marketing_dbt',
            isPrimary: false,
            precedence: 1,
            dbtConnection: bitbucketConnection,
            warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
            hasCredentialError: false,
        };

        it('creates a Bitbucket source with its username and API token', async () => {
            projectDbtSourcesModel.createSource.mockResolvedValue(
                storedBitbucketSource as never,
            );
            const service = getService();

            const created = await service.createProjectDbtSource(
                adminAccount,
                projectUuid,
                {
                    name: 'marketing_dbt',
                    dbtConnection: bitbucketConnection,
                },
            );

            expect(projectDbtSourcesModel.createSource).toHaveBeenCalledWith(
                projectUuid,
                expect.objectContaining({
                    isPrimary: false,
                    precedence: 1,
                    dbtConnection: bitbucketConnection,
                }),
                sourceWriteTransaction,
            );
            expect(
                githubAppInstallationsModel.findInstallationId,
            ).not.toHaveBeenCalled();
            expect(created).toMatchObject({
                type: DbtProjectType.BITBUCKET,
                repository: 'acme/marketing-dbt',
                branch: 'main',
                projectSubPath: '/',
            });
            expect(created).not.toHaveProperty('dbtConnection');
        });

        it('rejects a Bitbucket source without an API token', async () => {
            const service = getService();
            const { personal_access_token: _token, ...withoutToken } =
                bitbucketConnection;

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'marketing_dbt',
                    dbtConnection: withoutToken as never,
                }),
            ).rejects.toThrow(/needs an API token/);
            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it('rejects a Bitbucket source without a username', async () => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'marketing_dbt',
                    dbtConnection: { ...bitbucketConnection, username: ' ' },
                }),
            ).rejects.toThrow(/needs a username/);
            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it('rejects unsafe dbt environment variables on a Bitbucket source', async () => {
            const service = getService();

            await expect(
                service.createProjectDbtSource(adminAccount, projectUuid, {
                    name: 'marketing_dbt',
                    dbtConnection: {
                        ...bitbucketConnection,
                        environment: [{ key: 'GIT_CONFIG_COUNT', value: '1' }],
                    },
                }),
            ).rejects.toThrow(/GIT_CONFIG_COUNT/);
            expect(projectDbtSourcesModel.createSource).not.toHaveBeenCalled();
        });

        it('strips the API token but keeps the username when loading a Bitbucket source for editing', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue(
                storedBitbucketSource as never,
            );
            const service = getService();

            const result = await service.getProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
            );

            expect(result.dbtConnection).not.toHaveProperty(
                'personal_access_token',
            );
            expect(result.dbtConnection).toMatchObject({
                type: DbtProjectType.BITBUCKET,
                username: 'analytics-bot',
                repository: 'acme/marketing-dbt',
            });
        });

        it('keeps the stored API token when an edit leaves it blank', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue(
                storedBitbucketSource as never,
            );
            projectDbtSourcesModel.updateSource.mockResolvedValue(
                storedBitbucketSource as never,
            );
            const service = getService();
            const { personal_access_token: _token, ...withoutToken } =
                bitbucketConnection;

            await service.updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                {
                    dbtConnection: {
                        ...withoutToken,
                        branch: 'release',
                    },
                },
            );

            expect(projectDbtSourcesModel.updateSource).toHaveBeenCalledWith(
                sourceUuid,
                expect.objectContaining({
                    dbtConnection: {
                        ...bitbucketConnection,
                        branch: 'release',
                    },
                }),
                sourceWriteTransaction,
            );
        });

        it('does not carry the stored API token to a different repository', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue(
                storedBitbucketSource as never,
            );
            const service = getService();
            const { personal_access_token: _token, ...withoutToken } =
                bitbucketConnection;

            await expect(
                service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    {
                        dbtConnection: {
                            ...withoutToken,
                            repository: 'other-org/other-repo',
                        },
                    },
                ),
            ).rejects.toThrow(/needs an API token/);
            expect(projectDbtSourcesModel.updateSource).not.toHaveBeenCalled();
        });

        it('saves a new API token when an edit changes the repository', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue(
                storedBitbucketSource as never,
            );
            projectDbtSourcesModel.updateSource.mockResolvedValue(
                storedBitbucketSource as never,
            );
            const service = getService();
            const moved = {
                ...bitbucketConnection,
                repository: 'other-org/other-repo',
                personal_access_token: 'new-token',
            };

            await service.updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                { dbtConnection: moved },
            );

            expect(projectDbtSourcesModel.updateSource).toHaveBeenCalledWith(
                sourceUuid,
                expect.objectContaining({ dbtConnection: moved }),
                sourceWriteTransaction,
            );
        });

        it('switches an existing GitHub source to Bitbucket', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                ...storedBitbucketSource,
                dbtConnection: githubConnection,
            } as never);
            projectDbtSourcesModel.updateSource.mockResolvedValue(
                storedBitbucketSource as never,
            );
            const service = getService();

            await service.updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                { dbtConnection: bitbucketConnection },
            );

            expect(projectDbtSourcesModel.updateSource).toHaveBeenCalledWith(
                sourceUuid,
                expect.objectContaining({
                    dbtConnection: bitbucketConnection,
                }),
                sourceWriteTransaction,
            );
        });
    });

    describe('deleteProjectDbtSource', () => {
        it('rejects a source uuid that belongs to a different project', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid: otherProjectUuid,
            } as never);
            const service = getService();

            await expect(
                service.deleteProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(projectDbtSourcesModel.deleteSource).not.toHaveBeenCalled();
        });

        it('deletes a source belonging to the project', async () => {
            projectDbtSourcesModel.getSource.mockResolvedValue({
                projectDbtSourceUuid: sourceUuid,
                projectUuid,
            } as never);
            const service = getService();

            await service.deleteProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
            );

            expect(projectDbtSourcesModel.deleteSource).toHaveBeenCalledWith(
                sourceUuid,
                sourceWriteTransaction,
            );
            expect(getSchedulerClient).not.toHaveBeenCalled();
            expect(schedulerClient.generateValidation).not.toHaveBeenCalled();
            expect(schedulerClient.indexCatalog).not.toHaveBeenCalled();
        });

        it("refuses the project's own source with today's message when individual compile is off", async () => {
            projectDbtSourcesModel.getSource.mockRejectedValue(
                new NotFoundError(
                    `Cannot find dbt source with id: ${primarySourceUuid}`,
                ),
            );
            const service = getService();

            await expect(
                service.deleteProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    primarySourceUuid,
                ),
            ).rejects.toThrow(
                `Cannot find dbt source with id: ${primarySourceUuid}`,
            );
            expect(projectDbtSourcesModel.deleteSource).not.toHaveBeenCalled();
            expect(
                projectModel.removeDbtSourceAndItsExplores,
            ).not.toHaveBeenCalled();
        });
    });

    describe('with individual dbt source compile on', () => {
        const additionalSource = {
            projectDbtSourceUuid: sourceUuid,
            projectUuid,
            name: 'jaffle-2',
            isPrimary: false,
            precedence: 1,
            dbtConnection: githubConnection,
            warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
            hasCredentialError: false,
        };
        const withoutProjectDbtConnection = () =>
            projectModel.get.mockResolvedValue({
                projectUuid,
                dbtConnection: { type: DbtProjectType.NONE },
            } as never);
        const removedCount = () =>
            analytics.track.mock.calls.find(
                ([event]) => event.event === 'dbt_source_removed',
            )?.[0].properties.dbtSourceCount;

        beforeEach(() => {
            individualDbtSourceCompile.enabled = true;
            projectDbtSourcesModel.getSource.mockReset();
        });

        describe('deleteProjectDbtSource', () => {
            it('schedules validation and catalog indexing after the source removal commits', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    additionalSource,
                );
                const { promise: removalFinished, resolve: finishRemoval } =
                    Promise.withResolvers<void>();
                const { promise: commit, resolve: finishCommit } =
                    Promise.withResolvers<void>();
                projectModel.runInDbtSourceWriteLock.mockImplementationOnce(
                    async (_projectUuid, writes) => {
                        await writes(sourceWriteTransaction);
                        finishRemoval();
                        await commit;
                    },
                );

                const deletion = getService().deleteProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                );
                await Promise.race([removalFinished, deletion]);

                expect(getSchedulerClient).not.toHaveBeenCalled();
                expect(
                    schedulerClient.generateValidation,
                ).not.toHaveBeenCalled();
                expect(schedulerClient.indexCatalog).not.toHaveBeenCalled();
                finishCommit();
                await deletion;

                const job = {
                    projectUuid,
                    organizationUuid: 'org-uuid',
                    userUuid: adminAccount.user.id,
                };
                expect(
                    schedulerClient.generateValidation,
                ).toHaveBeenCalledExactlyOnceWith({
                    ...job,
                    context: 'lightdash_app',
                });
                expect(
                    schedulerClient.indexCatalog,
                ).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({
                        ...job,
                        refreshMetadataBeforeIndex: true,
                    }),
                );
            });

            it('does not schedule jobs when the source removal rolls back', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    additionalSource,
                );
                projectModel.runInDbtSourceWriteLock.mockImplementationOnce(
                    async (_projectUuid, writes) => {
                        await writes(sourceWriteTransaction);
                        throw new Error('Source removal commit failed');
                    },
                );

                await expect(
                    getService().deleteProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        sourceUuid,
                    ),
                ).rejects.toThrow('Source removal commit failed');
                expect(getSchedulerClient).not.toHaveBeenCalled();
                expect(
                    schedulerClient.generateValidation,
                ).not.toHaveBeenCalled();
                expect(schedulerClient.indexCatalog).not.toHaveBeenCalled();
            });

            it("removes the project's own source and keeps the others", async () => {
                projectDbtSourcesModel.getSources.mockResolvedValue([
                    additionalSource,
                ] as never);
                const service = getService();

                await service.deleteProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    primarySourceUuid,
                );

                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).toHaveBeenCalledWith(
                    projectUuid,
                    primarySourceUuid,
                    'project',
                    sourceWriteTransaction,
                );
                expect(projectDbtSourcesModel.getSource).not.toHaveBeenCalled();
                expect(
                    projectDbtSourcesModel.deleteSource,
                ).not.toHaveBeenCalled();
                expect(removedCount()).toBe(1);
                expect(
                    analytics.track.mock.calls.find(
                        ([event]) => event.event === 'dbt_source_removed',
                    )?.[0].properties,
                ).toEqual({
                    organizationId: 'org-uuid',
                    projectId: projectUuid,
                    dbtSourceCount: 1,
                    dbtSourceId: primarySourceUuid,
                    isFirstSource: true,
                });
            });

            it('removes an additional source with its explores', async () => {
                projectDbtSourcesModel.getSources.mockResolvedValue([
                    additionalSource,
                ] as never);
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    additionalSource,
                );
                const service = getService();

                await service.deleteProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                );

                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).toHaveBeenCalledWith(
                    projectUuid,
                    sourceUuid,
                    'additional',
                    sourceWriteTransaction,
                );
                expect(
                    projectDbtSourcesModel.deleteSource,
                ).not.toHaveBeenCalled();
                expect(removedCount()).toBe(1);
                expect(
                    analytics.track.mock.calls.find(
                        ([event]) => event.event === 'dbt_source_removed',
                    )?.[0].properties,
                ).toMatchObject({
                    dbtSourceId: sourceUuid,
                    isFirstSource: false,
                });
            });

            it("removes the project's own source when it is the last one", async () => {
                const service = getService();

                await service.deleteProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    primarySourceUuid,
                );

                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).toHaveBeenCalledWith(
                    projectUuid,
                    primarySourceUuid,
                    'project',
                    sourceWriteTransaction,
                );
                expect(removedCount()).toBe(0);
            });

            it('removes the last additional source of a project with no dbt connection of its own', async () => {
                withoutProjectDbtConnection();
                projectDbtSourcesModel.getSources.mockResolvedValue([
                    additionalSource,
                ] as never);
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    additionalSource,
                );
                const service = getService();

                await service.deleteProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                );

                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).toHaveBeenCalledWith(
                    projectUuid,
                    sourceUuid,
                    'additional',
                    sourceWriteTransaction,
                );
                expect(removedCount()).toBe(0);
            });

            it('refuses a source of another project before anything is deleted', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue({
                    ...additionalSource,
                    projectUuid: otherProjectUuid,
                });
                const service = getService();

                await expect(
                    service.deleteProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        sourceUuid,
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).not.toHaveBeenCalled();
                expect(analytics.track).not.toHaveBeenCalled();
            });

            it('refuses a developer without manage permission before anything is read', async () => {
                const service = getService();

                await expect(
                    service.deleteProjectDbtSource(
                        developerAccount,
                        projectUuid,
                        primarySourceUuid,
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).not.toHaveBeenCalled();
            });

            it("refuses the project's own source of a preview project", async () => {
                projectModel.get.mockResolvedValue({
                    projectUuid,
                    dbtConnection: primaryDbtConnection,
                    upstreamProjectUuid: otherProjectUuid,
                } as never);
                const service = getService();

                await expect(
                    service.deleteProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        primarySourceUuid,
                    ),
                ).rejects.toThrow(
                    'The first dbt source of a preview project cannot be removed',
                );
                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).not.toHaveBeenCalled();
            });

            it("cannot find the project's own source when the project has no dbt connection of its own", async () => {
                withoutProjectDbtConnection();
                projectDbtSourcesModel.getSource.mockRejectedValue(
                    new NotFoundError(
                        `Cannot find dbt source with id: ${primarySourceUuid}`,
                    ),
                );
                const service = getService();

                await expect(
                    service.deleteProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        primarySourceUuid,
                    ),
                ).rejects.toThrow(NotFoundError);
                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).not.toHaveBeenCalled();
            });
        });

        describe('a project with no dbt connection of its own', () => {
            beforeEach(() => {
                withoutProjectDbtConnection();
            });

            it('lists only the stored sources', async () => {
                projectDbtSourcesModel.getSources.mockResolvedValue([
                    additionalSource,
                ] as never);
                const service = getService();

                const sources = await service.getProjectDbtSources(
                    adminAccount,
                    projectUuid,
                );

                expect(sources).toEqual([
                    expect.objectContaining({
                        projectDbtSourceUuid: sourceUuid,
                        isPrimary: false,
                    }),
                ]);
            });

            it('lists nothing when every source is removed', async () => {
                const service = getService();

                await expect(
                    service.getProjectDbtSources(adminAccount, projectUuid),
                ).resolves.toEqual([]);
            });

            describe('when individual compile is off and the project has an added source', () => {
                beforeEach(() => {
                    individualDbtSourceCompile.enabled = false;
                    projectDbtSourcesModel.getSources.mockResolvedValue([
                        additionalSource,
                    ] as never);
                    projectDbtSourcesModel.hasSources.mockResolvedValue(true);
                    projectModel.hasPrimaryExploreNameAllocations.mockResolvedValue(
                        true,
                    );
                });

                it("lists the project's own source of type none and the stored sources, as before", async () => {
                    const sources = await getService().getProjectDbtSources(
                        adminAccount,
                        projectUuid,
                    );

                    expect(sources).toEqual([
                        expect.objectContaining({
                            projectDbtSourceUuid: primarySourceUuid,
                            name: 'dbt_project',
                            isPrimary: true,
                            type: DbtProjectType.NONE,
                        }),
                        expect.objectContaining({
                            projectDbtSourceUuid: sourceUuid,
                            isPrimary: false,
                        }),
                    ]);
                });

                it("refuses a new source with the name of the project's own source, as before", async () => {
                    githubAppInstallationsModel.findInstallationId.mockResolvedValue(
                        '123',
                    );

                    await expect(
                        getService().createProjectDbtSource(
                            adminAccount,
                            projectUuid,
                            {
                                name: 'dbt_project',
                                dbtConnection: githubConnection,
                            },
                        ),
                    ).rejects.toThrow(
                        new AlreadyExistsError(
                            'A dbt source named "dbt_project" already exists on this project',
                        ),
                    );
                    expect(
                        projectDbtSourcesModel.createSource,
                    ).not.toHaveBeenCalled();
                    expect(
                        projectModel.hasPrimaryExploreNameAllocations,
                    ).not.toHaveBeenCalled();
                });

                it("refuses to rename an additional source to the name of the project's own source, as before", async () => {
                    projectDbtSourcesModel.getSource.mockResolvedValue(
                        additionalSource,
                    );

                    await expect(
                        getService().updateProjectDbtSource(
                            adminAccount,
                            projectUuid,
                            sourceUuid,
                            { name: 'dbt_project' },
                        ),
                    ).rejects.toThrow(
                        new AlreadyExistsError(
                            'A dbt source named "dbt_project" already exists on this project',
                        ),
                    );
                    expect(
                        projectDbtSourcesModel.updateSource,
                    ).not.toHaveBeenCalled();
                });

                it("renames the project's own source, as before", async () => {
                    await getService().updateProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        primarySourceUuid,
                        { name: 'renamed' },
                    );

                    expect(
                        projectModel.updateDbtSourceName,
                    ).toHaveBeenCalledWith(
                        projectUuid,
                        'renamed',
                        sourceWriteTransaction,
                    );
                });
            });

            it("still lists the project's own source of type none when individual compile is off", async () => {
                individualDbtSourceCompile.enabled = false;
                const service = getService();

                const sources = await service.getProjectDbtSources(
                    adminAccount,
                    projectUuid,
                );

                expect(sources).toEqual([
                    expect.objectContaining({
                        projectDbtSourceUuid: primarySourceUuid,
                        isPrimary: true,
                        type: DbtProjectType.NONE,
                    }),
                ]);
            });

            it('frees the stored name when the project keeps no record of a first source', async () => {
                githubAppInstallationsModel.findInstallationId.mockResolvedValue(
                    '123',
                );
                projectDbtSourcesModel.createSource.mockResolvedValue({
                    ...additionalSource,
                    name: 'dbt_project',
                });
                const service = getService();

                await service.createProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    { name: 'dbt_project', dbtConnection: githubConnection },
                );

                expect(
                    projectDbtSourcesModel.createSource,
                ).toHaveBeenCalledWith(
                    projectUuid,
                    expect.objectContaining({
                        name: 'dbt_project',
                        isPrimary: false,
                        precedence: 1,
                    }),
                    sourceWriteTransaction,
                );
                expect(
                    analytics.track.mock.calls.find(
                        ([event]) => event.event === 'dbt_source_added',
                    )?.[0].properties.dbtSourceCount,
                ).toBe(1);
            });

            it("cannot get the project's own source", async () => {
                projectDbtSourcesModel.getSource.mockRejectedValue(
                    new NotFoundError(
                        `Cannot find dbt source with id: ${primarySourceUuid}`,
                    ),
                );
                const service = getService();

                await expect(
                    service.getProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        primarySourceUuid,
                    ),
                ).rejects.toThrow(NotFoundError);
            });

            it("cannot rename the project's own source", async () => {
                projectDbtSourcesModel.getSource.mockRejectedValue(
                    new NotFoundError(
                        `Cannot find dbt source with id: ${primarySourceUuid}`,
                    ),
                );
                const service = getService();

                await expect(
                    service.updateProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        primarySourceUuid,
                        { name: 'renamed' },
                    ),
                ).rejects.toThrow(NotFoundError);
                expect(projectModel.updateDbtSourceName).not.toHaveBeenCalled();
            });

            it('lets an additional source take the stored name when the project keeps no record of a first source', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    additionalSource,
                );
                projectDbtSourcesModel.updateSource.mockResolvedValue({
                    ...additionalSource,
                    name: 'dbt_project',
                });
                const service = getService();

                await service.updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    { name: 'dbt_project' },
                );

                expect(
                    projectDbtSourcesModel.updateSource,
                ).toHaveBeenCalledWith(
                    sourceUuid,
                    {
                        name: 'dbt_project',
                        dbtConnection: undefined,
                        warehouseLocation: undefined,
                    },
                    sourceWriteTransaction,
                );
            });

            describe('when the project keeps the record of its removed first source', () => {
                const reservedNameMessage =
                    'The name "dbt_project" belongs to the first source of this project, which was removed. Choose another name for this source.';

                beforeEach(() => {
                    projectModel.hasPrimaryExploreNameAllocations.mockResolvedValue(
                        true,
                    );
                    projectDbtSourcesModel.getSources.mockResolvedValue([
                        additionalSource,
                    ] as never);
                    projectDbtSourcesModel.hasSources.mockResolvedValue(true);
                    githubAppInstallationsModel.findInstallationId.mockResolvedValue(
                        '123',
                    );
                });

                it('refuses a new source with the name of the removed first source', async () => {
                    const create = getService().createProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        {
                            name: 'dbt_project',
                            dbtConnection: githubConnection,
                        },
                    );

                    await expect(create).rejects.toThrow(AlreadyExistsError);
                    await expect(create).rejects.toThrow(reservedNameMessage);
                    expect(
                        projectModel.hasPrimaryExploreNameAllocations,
                    ).toHaveBeenCalledWith(projectUuid, sourceWriteTransaction);
                    expect(
                        projectDbtSourcesModel.createSource,
                    ).not.toHaveBeenCalled();
                });

                it('refuses a Lightdash CLI source with the name of the removed first source', async () => {
                    await expect(
                        getService().createProjectDbtSource(
                            adminAccount,
                            projectUuid,
                            {
                                name: 'dbt_project',
                                dbtConnection: { type: DbtProjectType.NONE },
                            },
                        ),
                    ).rejects.toThrow(reservedNameMessage);
                    expect(
                        projectDbtSourcesModel.createSource,
                    ).not.toHaveBeenCalled();
                });

                it('refuses to rename a source to the name of the removed first source', async () => {
                    projectDbtSourcesModel.getSource.mockResolvedValue(
                        additionalSource,
                    );

                    const update = getService().updateProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        sourceUuid,
                        { name: 'dbt_project' },
                    );

                    await expect(update).rejects.toThrow(AlreadyExistsError);
                    await expect(update).rejects.toThrow(reservedNameMessage);
                    expect(
                        projectDbtSourcesModel.updateSource,
                    ).not.toHaveBeenCalled();
                });

                it('accepts another name', async () => {
                    projectDbtSourcesModel.createSource.mockResolvedValue({
                        ...additionalSource,
                        name: 'dbt_project_copy',
                    });

                    await getService().createProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        {
                            name: 'dbt_project_copy',
                            dbtConnection: githubConnection,
                        },
                    );

                    expect(
                        projectDbtSourcesModel.createSource,
                    ).toHaveBeenCalledWith(
                        projectUuid,
                        expect.objectContaining({ name: 'dbt_project_copy' }),
                        sourceWriteTransaction,
                    );
                });

                it('still saves a source that already holds the name when the name does not change', async () => {
                    const holder = { ...additionalSource, name: 'dbt_project' };
                    projectDbtSourcesModel.getSource.mockResolvedValue(holder);
                    projectDbtSourcesModel.updateSource.mockResolvedValue(
                        holder,
                    );

                    await getService().updateProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        sourceUuid,
                        { name: 'dbt_project' },
                    );

                    expect(
                        projectDbtSourcesModel.updateSource,
                    ).toHaveBeenCalledWith(
                        sourceUuid,
                        {
                            name: 'dbt_project',
                            dbtConnection: undefined,
                            warehouseLocation: undefined,
                        },
                        sourceWriteTransaction,
                    );
                });
            });
        });
    });

    describe('sources in GitLab, Azure DevOps, dbt Cloud or a local dbt folder', () => {
        const gitlabConnection = {
            type: DbtProjectType.GITLAB,
            personal_access_token: 'synthetic-gitlab-token',
            repository: 'acme/finance-dbt',
            branch: 'main',
            project_sub_path: '/finance',
            host_domain: 'gitlab.example.com',
        } as const;
        const azureConnection = {
            type: DbtProjectType.AZURE_DEVOPS,
            personal_access_token: 'synthetic-azure-token',
            organization: 'acme',
            project: 'analytics',
            repository: 'finance-dbt',
            branch: 'main',
            project_sub_path: '/finance',
        } as const;
        const dbtCloudConnection = {
            type: DbtProjectType.DBT_CLOUD_IDE,
            api_key: 'synthetic-dbt-cloud-key',
            environment_id: '1234',
            discovery_api_endpoint: 'https://metadata.example.com/graphql',
            webhook_hmac_secret: 'synthetic-webhook-secret',
        } as const;
        const localConnection = {
            type: DbtProjectType.DBT,
            project_dir: '/usr/app/finance',
            target: 'prod',
        } as const;
        const connections: Array<[string, DbtProjectConfig]> = [
            ['GitLab', gitlabConnection],
            ['Azure DevOps', azureConnection],
            ['dbt Cloud', dbtCloudConnection],
            ['local dbt', localConnection],
        ];
        const storedSource = (dbtConnection: DbtProjectConfig) => ({
            projectDbtSourceUuid: sourceUuid,
            projectUuid,
            name: 'finance_dbt',
            isPrimary: false,
            precedence: 1,
            dbtConnection,
            warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
            hasCredentialError: false,
        });
        const withoutSecrets = (
            dbtConnection: DbtProjectConfig,
        ): Record<string, unknown> =>
            Object.fromEntries(
                Object.entries(dbtConnection).filter(
                    ([key]) =>
                        ![
                            'personal_access_token',
                            'api_key',
                            'webhook_hmac_secret',
                        ].includes(key),
                ),
            );
        const update = (dbtConnection: object) =>
            getService().updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                { dbtConnection: dbtConnection as never },
            );

        describe('with individual dbt source compile off', () => {
            it.each(connections)(
                'refuses a %s source with the same message as today',
                async (_place, dbtConnection) => {
                    await expect(
                        getService().createProjectDbtSource(
                            adminAccount,
                            projectUuid,
                            { name: 'finance_dbt', dbtConnection },
                        ),
                    ).rejects.toThrow(
                        new ParameterError(
                            'Additional dbt sources currently support GitHub and Bitbucket connections only',
                        ),
                    );
                    expect(
                        projectDbtSourcesModel.createSource,
                    ).not.toHaveBeenCalled();
                },
            );

            it.each(connections)(
                'refuses to move a source to %s with the same message as today',
                async (_place, dbtConnection) => {
                    projectDbtSourcesModel.getSource.mockResolvedValue(
                        storedSource(githubConnection) as never,
                    );

                    await expect(update(dbtConnection)).rejects.toThrow(
                        new ParameterError(
                            'Additional dbt sources currently support GitHub and Bitbucket connections only',
                        ),
                    );
                    expect(
                        projectDbtSourcesModel.updateSource,
                    ).not.toHaveBeenCalled();
                },
            );
        });

        describe('with individual dbt source compile on', () => {
            beforeEach(() => {
                individualDbtSourceCompile.enabled = true;
                projectDbtSourcesModel.getSource.mockReset();
            });

            it.each(connections)(
                'adds a %s source with its connection',
                async (_place, dbtConnection) => {
                    projectDbtSourcesModel.createSource.mockResolvedValue(
                        storedSource(dbtConnection) as never,
                    );

                    const created = await getService().createProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        { name: 'finance_dbt', dbtConnection },
                    );

                    expect(
                        projectDbtSourcesModel.createSource,
                    ).toHaveBeenCalledWith(
                        projectUuid,
                        expect.objectContaining({ dbtConnection }),
                        sourceWriteTransaction,
                    );
                    expect(created.type).toBe(dbtConnection.type);
                    expect(JSON.stringify(created)).not.toMatch(/synthetic/);
                },
            );

            it.each(connections)(
                'moves a GitHub source to %s',
                async (_place, dbtConnection) => {
                    projectDbtSourcesModel.getSource.mockResolvedValue(
                        storedSource(githubConnection) as never,
                    );
                    projectDbtSourcesModel.updateSource.mockResolvedValue(
                        storedSource(dbtConnection) as never,
                    );

                    await update(dbtConnection);

                    expect(
                        projectDbtSourcesModel.updateSource,
                    ).toHaveBeenCalledWith(
                        sourceUuid,
                        expect.objectContaining({ dbtConnection }),
                        sourceWriteTransaction,
                    );
                },
            );

            it('refuses a local dbt source where the server does not allow local dbt projects', async () => {
                await expect(
                    getService({
                        mode: LightdashMode.CLOUD_BETA,
                    }).createProjectDbtSource(adminAccount, projectUuid, {
                        name: 'finance_dbt',
                        dbtConnection: localConnection,
                    }),
                ).rejects.toThrow(
                    new ParameterError(
                        'This server does not allow a local dbt project as a source',
                    ),
                );
                expect(
                    projectDbtSourcesModel.createSource,
                ).not.toHaveBeenCalled();
            });

            it.each(connections)(
                'refuses Lightdash YAML models in a %s source',
                async (_place, dbtConnection) => {
                    await expect(
                        getService().createProjectDbtSource(
                            adminAccount,
                            projectUuid,
                            {
                                name: 'finance_dbt',
                                dbtConnection: {
                                    ...dbtConnection,
                                    semanticLayer: 'lightdash',
                                } as never,
                            },
                        ),
                    ).rejects.toThrow(
                        new ParameterError(
                            'Lightdash YAML models need a GitHub or Bitbucket source',
                        ),
                    );
                    expect(
                        projectDbtSourcesModel.createSource,
                    ).not.toHaveBeenCalled();
                },
            );

            it.each(connections)(
                'refuses Lightdash YAML models when a source moves to %s',
                async (_place, dbtConnection) => {
                    projectDbtSourcesModel.getSource.mockResolvedValue(
                        storedSource(dbtConnection) as never,
                    );

                    await expect(
                        update({
                            ...dbtConnection,
                            semanticLayer: 'lightdash',
                        }),
                    ).rejects.toThrow(
                        'Lightdash YAML models need a GitHub or Bitbucket source',
                    );
                    expect(
                        projectDbtSourcesModel.updateSource,
                    ).not.toHaveBeenCalled();
                },
            );

            it.each(connections)(
                'rejects unsafe dbt environment variables on a %s source',
                async (_place, dbtConnection) => {
                    await expect(
                        getService().createProjectDbtSource(
                            adminAccount,
                            projectUuid,
                            {
                                name: 'finance_dbt',
                                dbtConnection: {
                                    ...dbtConnection,
                                    environment: [
                                        {
                                            key: 'GIT_SSH_COMMAND',
                                            value: 'echo unsafe',
                                        },
                                    ],
                                } as never,
                            },
                        ),
                    ).rejects.toThrow(/GIT_SSH_COMMAND/);
                },
            );

            it.each([
                [
                    'GitLab',
                    gitlabConnection,
                    'A GitLab source needs a personal access token. Enter the token again when you change the host or repository.',
                ],
                [
                    'Azure DevOps',
                    azureConnection,
                    'An Azure DevOps source needs a personal access token. Enter the token again when you change the organization, project or repository.',
                ],
                [
                    'dbt Cloud',
                    dbtCloudConnection,
                    'A dbt Cloud source needs an API key. Enter the key again when you change the environment or the discovery API endpoint.',
                ],
            ])(
                'refuses a %s source without its credential',
                async (_place, dbtConnection, message) => {
                    await expect(
                        getService().createProjectDbtSource(
                            adminAccount,
                            projectUuid,
                            {
                                name: 'finance_dbt',
                                dbtConnection: withoutSecrets(
                                    dbtConnection,
                                ) as never,
                            },
                        ),
                    ).rejects.toThrow(new ParameterError(message));
                    expect(
                        projectDbtSourcesModel.createSource,
                    ).not.toHaveBeenCalled();
                },
            );

            it.each(connections)(
                'never returns the credentials of a %s source',
                async (_place, dbtConnection) => {
                    projectDbtSourcesModel.getSource.mockResolvedValue(
                        storedSource(dbtConnection) as never,
                    );
                    projectDbtSourcesModel.getSources.mockResolvedValue([
                        storedSource(dbtConnection) as never,
                    ]);
                    const service = getService();

                    const [read, listed] = await Promise.all([
                        service.getProjectDbtSource(
                            adminAccount,
                            projectUuid,
                            sourceUuid,
                        ),
                        service.getProjectDbtSources(adminAccount, projectUuid),
                    ]);

                    expect(read.dbtConnection).toEqual(
                        withoutSecrets(dbtConnection),
                    );
                    expect(JSON.stringify([read, listed])).not.toMatch(
                        /synthetic/,
                    );
                },
            );

            it.each([
                ['GitLab', gitlabConnection, { branch: 'release' }],
                ['Azure DevOps', azureConnection, { branch: 'release' }],
                ['dbt Cloud', dbtCloudConnection, { tags: ['finance'] }],
            ])(
                'keeps the stored credentials of a %s source when an edit leaves them out',
                async (_place, dbtConnection, change) => {
                    projectDbtSourcesModel.getSource.mockResolvedValue(
                        storedSource(dbtConnection) as never,
                    );
                    projectDbtSourcesModel.updateSource.mockResolvedValue(
                        storedSource(dbtConnection) as never,
                    );

                    await update({
                        ...withoutSecrets(dbtConnection),
                        ...change,
                    });

                    expect(
                        projectDbtSourcesModel.updateSource,
                    ).toHaveBeenCalledWith(
                        sourceUuid,
                        expect.objectContaining({
                            dbtConnection: { ...dbtConnection, ...change },
                        }),
                        sourceWriteTransaction,
                    );
                },
            );

            it.each([
                [
                    'GitLab host',
                    gitlabConnection,
                    { host_domain: 'gitlab.other.example.com' },
                    /GitLab source needs a personal access token/,
                ],
                [
                    'GitLab repository',
                    gitlabConnection,
                    { repository: 'other-group/other-dbt' },
                    /GitLab source needs a personal access token/,
                ],
                [
                    'Azure DevOps organization',
                    azureConnection,
                    { organization: 'other-org' },
                    /Azure DevOps source needs a personal access token/,
                ],
                [
                    'Azure DevOps project',
                    azureConnection,
                    { project: 'other-project' },
                    /Azure DevOps source needs a personal access token/,
                ],
                [
                    'Azure DevOps repository',
                    azureConnection,
                    { repository: 'other-dbt' },
                    /Azure DevOps source needs a personal access token/,
                ],
                [
                    'dbt Cloud environment',
                    dbtCloudConnection,
                    { environment_id: '5678' },
                    /dbt Cloud source needs an API key/,
                ],
                [
                    'dbt Cloud discovery API endpoint',
                    dbtCloudConnection,
                    {
                        discovery_api_endpoint:
                            'https://metadata.other.example.com/graphql',
                    },
                    /dbt Cloud source needs an API key/,
                ],
            ])(
                'does not carry the stored credentials to a new %s',
                async (_place, dbtConnection, change, message) => {
                    projectDbtSourcesModel.getSource.mockResolvedValue(
                        storedSource(dbtConnection) as never,
                    );

                    await expect(
                        update({ ...withoutSecrets(dbtConnection), ...change }),
                    ).rejects.toThrow(message);
                    expect(
                        projectDbtSourcesModel.updateSource,
                    ).not.toHaveBeenCalled();
                },
            );

            it('does not carry the stored webhook secret to a new dbt Cloud environment', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedSource(dbtCloudConnection) as never,
                );
                projectDbtSourcesModel.updateSource.mockResolvedValue(
                    storedSource(dbtCloudConnection) as never,
                );
                const { webhook_hmac_secret: _secret, ...moved } = {
                    ...dbtCloudConnection,
                    environment_id: '5678',
                    api_key: 'synthetic-new-dbt-cloud-key',
                };

                await update(moved);

                expect(
                    projectDbtSourcesModel.updateSource,
                ).toHaveBeenCalledWith(
                    sourceUuid,
                    expect.objectContaining({ dbtConnection: moved }),
                    sourceWriteTransaction,
                );
            });

            it('saves a new token when an edit moves a GitLab source to another repository', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedSource(gitlabConnection) as never,
                );
                projectDbtSourcesModel.updateSource.mockResolvedValue(
                    storedSource(gitlabConnection) as never,
                );
                const moved = {
                    ...gitlabConnection,
                    repository: 'other-group/other-dbt',
                    personal_access_token: 'synthetic-new-gitlab-token',
                };

                await update(moved);

                expect(
                    projectDbtSourcesModel.updateSource,
                ).toHaveBeenCalledWith(
                    sourceUuid,
                    expect.objectContaining({ dbtConnection: moved }),
                    sourceWriteTransaction,
                );
            });

            it('lists where each source reads its models from', async () => {
                projectDbtSourcesModel.getSources.mockResolvedValue(
                    connections.map(([, dbtConnection], index) => ({
                        ...storedSource(dbtConnection),
                        projectDbtSourceUuid: `source-${index}`,
                        name: `source_${index}`,
                        precedence: index + 1,
                    })) as never,
                );

                const sources = await getService().getProjectDbtSources(
                    adminAccount,
                    projectUuid,
                );

                expect(
                    sources
                        .slice(1)
                        .map(
                            ({
                                type,
                                repository,
                                branch,
                                projectSubPath,
                                semanticLayer,
                            }) => ({
                                type,
                                repository,
                                branch,
                                projectSubPath,
                                semanticLayer,
                            }),
                        ),
                ).toEqual([
                    {
                        type: DbtProjectType.GITLAB,
                        repository: 'acme/finance-dbt',
                        branch: 'main',
                        projectSubPath: '/finance',
                        semanticLayer: 'dbt',
                    },
                    {
                        type: DbtProjectType.AZURE_DEVOPS,
                        repository: 'finance-dbt',
                        branch: 'main',
                        projectSubPath: '/finance',
                        semanticLayer: 'dbt',
                    },
                    {
                        type: DbtProjectType.DBT_CLOUD_IDE,
                        repository: null,
                        branch: null,
                        projectSubPath: null,
                        semanticLayer: 'dbt',
                    },
                    {
                        type: DbtProjectType.DBT,
                        repository: null,
                        branch: null,
                        projectSubPath: '/usr/app/finance',
                        semanticLayer: 'dbt',
                    },
                ]);
            });

            it("keeps the summary of a project's own dbt Cloud connection as it is", async () => {
                projectModel.get.mockResolvedValue({
                    projectUuid,
                    dbtConnection: dbtCloudConnection,
                } as never);

                const [primary] = await getService().getProjectDbtSources(
                    adminAccount,
                    projectUuid,
                );

                expect(primary).not.toHaveProperty('semanticLayer');
                expect(primary).toMatchObject({
                    repository: null,
                    branch: null,
                    projectSubPath: null,
                });
            });
        });
    });
    describe('a source that the Lightdash CLI deploys', () => {
        const cliConnection = { type: DbtProjectType.NONE } as const;
        const storedCliSource = {
            projectDbtSourceUuid: sourceUuid,
            projectUuid,
            name: 'marketing_cli',
            isPrimary: false,
            precedence: 1,
            dbtConnection: cliConnection,
            warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
            hasCredentialError: false,
        };

        describe('with individual dbt source compile off', () => {
            it('refuses a CLI source with the same message as today', async () => {
                await expect(
                    getService().createProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        { name: 'marketing_cli', dbtConnection: cliConnection },
                    ),
                ).rejects.toThrow(
                    new ParameterError(
                        'Additional dbt sources currently support GitHub and Bitbucket connections only',
                    ),
                );
                expect(
                    projectDbtSourcesModel.createSource,
                ).not.toHaveBeenCalled();
            });

            it('refuses to move a source to the CLI with the same message as today', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue({
                    ...storedCliSource,
                    dbtConnection: githubConnection,
                } as never);

                await expect(
                    getService().updateProjectDbtSource(
                        adminAccount,
                        projectUuid,
                        sourceUuid,
                        { dbtConnection: cliConnection },
                    ),
                ).rejects.toThrow(
                    new ParameterError(
                        'Additional dbt sources currently support GitHub and Bitbucket connections only',
                    ),
                );
                expect(
                    projectDbtSourcesModel.updateSource,
                ).not.toHaveBeenCalled();
            });
        });

        describe('with individual dbt source compile on', () => {
            beforeEach(() => {
                individualDbtSourceCompile.enabled = true;
                projectDbtSourcesModel.getSource.mockReset();
            });

            it('adds a CLI source that stores only its type', async () => {
                projectDbtSourcesModel.createSource.mockResolvedValue(
                    storedCliSource as never,
                );

                const created = await getService().createProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    {
                        name: 'marketing_cli',
                        dbtConnection: {
                            type: DbtProjectType.NONE,
                            target: 'prod',
                            selector: 'tag:daily',
                            environment: [{ key: 'DBT_ENV', value: 'prod' }],
                            hideRefreshButton: true,
                        },
                    },
                );

                expect(
                    projectDbtSourcesModel.createSource,
                ).toHaveBeenCalledWith(
                    projectUuid,
                    expect.objectContaining({
                        name: 'marketing_cli',
                        dbtConnection: { type: DbtProjectType.NONE },
                    }),
                    sourceWriteTransaction,
                );
                expect(created.type).toBe(DbtProjectType.NONE);
            });

            it('moves a GitHub source to the CLI', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue({
                    ...storedCliSource,
                    dbtConnection: githubConnection,
                } as never);
                projectDbtSourcesModel.updateSource.mockResolvedValue(
                    storedCliSource as never,
                );

                await getService().updateProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                    {
                        dbtConnection: {
                            type: DbtProjectType.NONE,
                            target: 'prod',
                        },
                    },
                );

                expect(
                    projectDbtSourcesModel.updateSource,
                ).toHaveBeenCalledWith(
                    sourceUuid,
                    expect.objectContaining({
                        dbtConnection: { type: DbtProjectType.NONE },
                    }),
                    sourceWriteTransaction,
                );
            });

            it('lists a CLI source with type none', async () => {
                projectDbtSourcesModel.getSources.mockResolvedValue([
                    storedCliSource,
                ] as never);

                const sources = await getService().getProjectDbtSources(
                    adminAccount,
                    projectUuid,
                );

                expect(
                    sources.find(
                        (source) => source.projectDbtSourceUuid === sourceUuid,
                    ),
                ).toEqual(
                    expect.objectContaining({
                        name: 'marketing_cli',
                        type: DbtProjectType.NONE,
                        repository: null,
                    }),
                );
            });

            it('removes a CLI source with its explores and names', async () => {
                projectModel.get.mockResolvedValue({
                    projectUuid,
                    dbtConnection: { type: DbtProjectType.NONE },
                } as never);
                projectDbtSourcesModel.getSources.mockResolvedValue([
                    storedCliSource,
                ] as never);
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedCliSource as never,
                );

                await getService().deleteProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                );

                expect(
                    projectModel.removeDbtSourceAndItsExplores,
                ).toHaveBeenCalledWith(
                    projectUuid,
                    sourceUuid,
                    'additional',
                    sourceWriteTransaction,
                );
            });

            it('reads a CLI source with its type', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedCliSource as never,
                );

                const source = await getService().getProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                );

                expect(source.type).toBe(DbtProjectType.NONE);
                expect(source.dbtConnection).toEqual({
                    type: DbtProjectType.NONE,
                });
            });
        });
    });

    describe('a source from an uploaded dbt manifest', () => {
        const manifestJson = JSON.stringify({
            metadata: {
                dbt_schema_version:
                    'https://schemas.getdbt.com/dbt/manifest/v12.json',
                generated_at: '2026-12-01T00:00:00Z',
                adapter_type: 'postgres',
            },
            nodes: {},
            metrics: {},
        });
        const newManifestJson = manifestJson.replace(
            '2026-12-01',
            '2026-12-02',
        );
        const manifestConnection = {
            type: DbtProjectType.MANIFEST,
            manifest: manifestJson,
            hideRefreshButton: false,
        } as const;
        const storedManifestSource = {
            projectDbtSourceUuid: sourceUuid,
            projectUuid,
            name: 'uploaded_models',
            isPrimary: false,
            precedence: 1,
            dbtConnection: manifestConnection,
            warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
            hasCredentialError: false,
        };
        const create = (dbtConnection: object) =>
            getService().createProjectDbtSource(adminAccount, projectUuid, {
                name: 'uploaded_models',
                dbtConnection: dbtConnection as never,
            });
        const update = (dbtConnection: object) =>
            getService().updateProjectDbtSource(
                adminAccount,
                projectUuid,
                sourceUuid,
                { dbtConnection: dbtConnection as never },
            );

        describe('with individual dbt source compile off', () => {
            it('returns the manifest of a source read as today', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedManifestSource as never,
                );

                const source = await getService().getProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                );

                expect(source.dbtConnection).toEqual(manifestConnection);
            });

            it('refuses an update that leaves the manifest out', async () => {
                mixedWarehouseConnections.enabled = true;
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedManifestSource as never,
                );

                await expect(
                    update({
                        type: DbtProjectType.MANIFEST,
                        hideRefreshButton: false,
                    }),
                ).rejects.toThrow(
                    new ParameterError(
                        'A manifest source needs the manifest JSON',
                    ),
                );
                expect(
                    projectDbtSourcesModel.updateSource,
                ).not.toHaveBeenCalled();
            });
        });

        describe('with individual dbt source compile on', () => {
            beforeEach(() => {
                individualDbtSourceCompile.enabled = true;
                projectDbtSourcesModel.getSource.mockReset();
            });

            it('adds a manifest source without mixed warehouse connections', async () => {
                projectDbtSourcesModel.createSource.mockResolvedValue(
                    storedManifestSource as never,
                );

                const created = await create(manifestConnection);

                expect(
                    projectDbtSourcesModel.createSource,
                ).toHaveBeenCalledWith(
                    projectUuid,
                    expect.objectContaining({
                        name: 'uploaded_models',
                        dbtConnection: manifestConnection,
                    }),
                    sourceWriteTransaction,
                );
                expect(created).toEqual(
                    expect.objectContaining({
                        type: DbtProjectType.MANIFEST,
                        repository: null,
                        branch: null,
                        projectSubPath: null,
                    }),
                );
                expect(JSON.stringify(created)).not.toContain('2026-12-01');
            });

            it.each([
                [
                    'an empty manifest',
                    '',
                    'A manifest source needs the manifest JSON',
                ],
                [
                    'a blank manifest',
                    '   ',
                    'A manifest source needs the manifest JSON',
                ],
                [
                    'text that is not JSON',
                    'not json',
                    'The manifest is not valid JSON',
                ],
                [
                    'JSON that is not a dbt manifest',
                    '{}',
                    'The dbt manifest is invalid or uses an unsupported adapter.',
                ],
                [
                    'a manifest from an unsupported adapter',
                    manifestJson.replace('postgres', 'not_a_warehouse'),
                    'The dbt manifest is invalid or uses an unsupported adapter.',
                ],
                [
                    'a manifest of an unsupported version',
                    manifestJson.replace('v12.json', 'v1.json'),
                    'Unsupported dbt manifest version: v1',
                ],
            ])('refuses %s at save', async (_case, manifest, message) => {
                await expect(
                    create({ ...manifestConnection, manifest }),
                ).rejects.toThrow(new ParameterError(message));
                expect(
                    projectDbtSourcesModel.createSource,
                ).not.toHaveBeenCalled();
            });

            it('refuses a bad manifest on update', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedManifestSource as never,
                );

                await expect(
                    update({ ...manifestConnection, manifest: '{}' }),
                ).rejects.toThrow(
                    new ParameterError(
                        'The dbt manifest is invalid or uses an unsupported adapter.',
                    ),
                );
                expect(
                    projectDbtSourcesModel.updateSource,
                ).not.toHaveBeenCalled();
            });

            it('reads a manifest source without its manifest', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedManifestSource as never,
                );

                const source = await getService().getProjectDbtSource(
                    adminAccount,
                    projectUuid,
                    sourceUuid,
                );

                expect(source.type).toBe(DbtProjectType.MANIFEST);
                expect(source.dbtConnection).toEqual({
                    type: DbtProjectType.MANIFEST,
                    hideRefreshButton: false,
                });
            });

            it('lists a manifest source with its type and without its manifest', async () => {
                projectDbtSourcesModel.getSources.mockResolvedValue([
                    storedManifestSource,
                ] as never);

                const sources = await getService().getProjectDbtSources(
                    adminAccount,
                    projectUuid,
                );

                expect(
                    sources.find(
                        (source) => source.projectDbtSourceUuid === sourceUuid,
                    ),
                ).toEqual(
                    expect.objectContaining({
                        name: 'uploaded_models',
                        type: DbtProjectType.MANIFEST,
                        repository: null,
                    }),
                );
                expect(JSON.stringify(sources)).not.toContain('2026-12-01');
            });

            it('keeps the stored manifest when an update leaves it out', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedManifestSource as never,
                );
                projectDbtSourcesModel.updateSource.mockResolvedValue(
                    storedManifestSource as never,
                );

                const updated = await update({
                    type: DbtProjectType.MANIFEST,
                    hideRefreshButton: true,
                });

                expect(
                    projectDbtSourcesModel.updateSource,
                ).toHaveBeenCalledWith(
                    sourceUuid,
                    expect.objectContaining({
                        dbtConnection: {
                            type: DbtProjectType.MANIFEST,
                            manifest: manifestJson,
                            hideRefreshButton: true,
                        },
                    }),
                    sourceWriteTransaction,
                );
                expect(JSON.stringify(updated)).not.toContain('2026-12-01');
            });

            it('replaces the stored manifest when an update sends a new one', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue(
                    storedManifestSource as never,
                );
                projectDbtSourcesModel.updateSource.mockResolvedValue(
                    storedManifestSource as never,
                );

                await update({
                    ...manifestConnection,
                    manifest: newManifestJson,
                });

                expect(
                    projectDbtSourcesModel.updateSource,
                ).toHaveBeenCalledWith(
                    sourceUuid,
                    expect.objectContaining({
                        dbtConnection: {
                            ...manifestConnection,
                            manifest: newManifestJson,
                        },
                    }),
                    sourceWriteTransaction,
                );
            });

            it('refuses to move a GitHub source to a manifest without one', async () => {
                projectDbtSourcesModel.getSource.mockResolvedValue({
                    ...storedManifestSource,
                    dbtConnection: githubConnection,
                } as never);

                await expect(
                    update({
                        type: DbtProjectType.MANIFEST,
                        hideRefreshButton: false,
                    }),
                ).rejects.toThrow(
                    new ParameterError(
                        'A manifest source needs the manifest JSON',
                    ),
                );
                expect(
                    projectDbtSourcesModel.updateSource,
                ).not.toHaveBeenCalled();
            });
        });
    });

    describe('explores that the Lightdash CLI deployed to the project itself', () => {
        const withoutProjectDbtConnection = () =>
            projectModel.get.mockResolvedValue({
                projectUuid,
                dbtConnection: { type: DbtProjectType.NONE },
            } as never);
        const noAccessAccount = fromSession(
            {
                ...adminSessionUser,
                ability: new Ability<PossibleAbilities>([]),
            },
            'session-cookie',
        );

        beforeEach(() => {
            projectModel.countCachedExploresForDbtSource.mockResolvedValue(3);
        });

        describe('with individual dbt source compile on', () => {
            beforeEach(() => {
                individualDbtSourceCompile.enabled = true;
            });

            it('counts the explores of the project own source when the project has no dbt connection', async () => {
                withoutProjectDbtConnection();

                await expect(
                    getService().getCliDeployedExplores(
                        viewerAccount,
                        projectUuid,
                    ),
                ).resolves.toEqual({ exploreCount: 3 });
                expect(
                    projectModel.countCachedExploresForDbtSource,
                ).toHaveBeenCalledWith(projectUuid, primarySourceUuid);
            });

            it('gives nothing when the project own source has no explores', async () => {
                withoutProjectDbtConnection();
                projectModel.countCachedExploresForDbtSource.mockResolvedValue(
                    0,
                );

                await expect(
                    getService().getCliDeployedExplores(
                        adminAccount,
                        projectUuid,
                    ),
                ).resolves.toBeNull();
            });

            it('gives nothing when the project has its own dbt connection', async () => {
                await expect(
                    getService().getCliDeployedExplores(
                        adminAccount,
                        projectUuid,
                    ),
                ).resolves.toBeNull();
                expect(
                    projectModel.countCachedExploresForDbtSource,
                ).not.toHaveBeenCalled();
            });

            it('refuses an account that cannot view the project', async () => {
                withoutProjectDbtConnection();

                await expect(
                    getService().getCliDeployedExplores(
                        noAccessAccount,
                        projectUuid,
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(
                    projectModel.countCachedExploresForDbtSource,
                ).not.toHaveBeenCalled();
            });
        });

        it('gives nothing with individual dbt source compile off', async () => {
            withoutProjectDbtConnection();

            await expect(
                getService().getCliDeployedExplores(adminAccount, projectUuid),
            ).resolves.toBeNull();
            expect(
                projectModel.countCachedExploresForDbtSource,
            ).not.toHaveBeenCalled();
        });
    });
});
