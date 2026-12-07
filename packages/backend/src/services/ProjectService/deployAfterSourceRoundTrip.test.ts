import {
    DbtProjectType,
    FeatureFlags,
    ParameterError,
    ProjectType,
    type Explore,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { type ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { ProjectService } from './ProjectService';
import { validExplore } from './ProjectService.mock';

const incompleteDeployRefusal =
    'A deploy to a project with multiple connections must send every explore of its dbt source';

const deployedExplore = (name: string): Explore => ({
    ...validExplore,
    name,
    baseTable: name,
    tables: {
        [name]: {
            ...validExplore.tables.a,
            name,
            dbtPackageName: 'core',
        },
    },
});

type ProjectState = {
    individualDbtSourceCompile: boolean;
    dbtConnectionType: DbtProjectType;
    connectionRoute?: 'single' | 'multi';
    hasAdditionalSources?: boolean;
    hasAllocations?: boolean;
    savedModelNames?: ReadonlySet<string> | null;
};

const setup = ({
    individualDbtSourceCompile,
    dbtConnectionType,
    connectionRoute = 'single',
    hasAdditionalSources = false,
    hasAllocations = true,
    savedModelNames = new Set(['orders', 'customers']),
}: ProjectState) => {
    const projectModel = {
        getConnectionRoute: vi.fn().mockResolvedValue(connectionRoute),
        getDbtSourceIdentity: vi.fn().mockResolvedValue({
            dbtSourceUuid: 'first',
            dbtSourceName: 'core',
        }),
        getPrimaryDbtSourceBinding: vi.fn().mockResolvedValue(null),
        hasExploreNameAllocations: vi.fn().mockResolvedValue(hasAllocations),
        getAllExploresFromCache: vi
            .fn<ProjectModel['getAllExploresFromCache']>()
            .mockResolvedValue({}),
        assertSourceDeployOwnership: vi.fn().mockResolvedValue(undefined),
        getLegacyPrimaryExploreNames: vi.fn().mockResolvedValue([]),
        getDeploySourcePresence: vi
            .fn()
            .mockResolvedValue(
                dbtConnectionType === DbtProjectType.NONE
                    ? 'first_source_without_dbt_connection'
                    : 'first_source_with_dbt_connection',
            ),
        getPlainPrimaryExploreModelNames: vi
            .fn()
            .mockResolvedValue(savedModelNames),
        getSummary: vi.fn().mockResolvedValue({
            projectUuid: 'project',
            organizationUuid: 'organization',
            type: ProjectType.DEFAULT,
        }),
        get: vi.fn().mockResolvedValue({
            projectUuid: 'project',
            organizationUuid: 'organization',
            dbtConnection: { type: dbtConnectionType },
        }),
        saveExploresToCache: vi
            .fn<ProjectModel['saveExploresToCache']>()
            .mockResolvedValue({ cachedExploreUuids: [] }),
    };
    const hasSources = vi.fn().mockResolvedValue(hasAdditionalSources);
    const service = new ProjectService({
        lightdashConfig: lightdashConfigMock,
        projectModel,
        projectDbtSourcesModel: {
            hasSources,
            getSourcesWithBindings: vi.fn(async () =>
                (await hasSources())
                    ? [
                          {
                              projectDbtSourceUuid: 'finance',
                              name: 'finance',
                              isPrimary: false,
                              dbtConnection: { type: DbtProjectType.NONE },
                              warehouseConnectionUuid: null,
                              warehouseLocation: {
                                  database: null,
                                  schema: null,
                              },
                          },
                      ]
                    : [],
            ),
        },
        dbtSourceRefCatalogModel: {
            getProjectNames: vi.fn().mockResolvedValue([]),
        },
        warehouseConnectionModel: {},
        featureFlagModel: {
            get: vi.fn(async ({ featureFlagId }) => ({
                id: featureFlagId,
                enabled:
                    featureFlagId === FeatureFlags.IndividualDbtSourceCompile &&
                    individualDbtSourceCompile,
            })),
        },
    } as unknown as ConstructorParameters<typeof ProjectService>[0]);
    const prepareSourceDeploy = vi.fn().mockResolvedValue({});
    Object.assign(service.multiConnectionCompiler, {
        prepareSourceDeploy,
        save: vi.fn().mockResolvedValue({ cachedExploreUuids: [] }),
    });
    vi.spyOn(
        service as unknown as {
            getConnectionStagedWriteChecks: () => unknown[];
        },
        'getConnectionStagedWriteChecks',
    ).mockReturnValue([]);
    vi.spyOn(
        service as unknown as {
            getConnectionExploreWriteChecks: () => unknown[];
        },
        'getConnectionExploreWriteChecks',
    ).mockReturnValue([]);
    vi.spyOn(
        service as unknown as {
            saveExploresAndIndexCatalog: (args: {
                saveExplores: (summary: { add: () => void }) => unknown;
            }) => Promise<{ indexCatalogJobUuid: string }>;
        },
        'saveExploresAndIndexCatalog',
    ).mockImplementation(async ({ saveExplores }) => {
        await saveExplores({ add: vi.fn() });
        return { indexCatalogJobUuid: 'job' };
    });
    const deploy = (
        complete: boolean | undefined,
        explores: Explore[],
        dbtModelNames?: string[],
        sourceUuid: string | null = null,
    ) =>
        service.saveDeployExplores({
            userUuid: 'user',
            projectUuid: 'project',
            explores,
            compilationSource: 'cli_deploy',
            complete,
            dbtModelNames,
            cliDeploy: { sourceUuid, target: null },
        });
    return { deploy, projectModel, prepareSourceDeploy, hasSources };
};

const ownConnections = [DbtProjectType.NONE, DbtProjectType.GITHUB];

describe('a deploy to a project that has one source again after a source was added, refreshed and removed', () => {
    describe.each(ownConnections)(
        'own connection %s, flag on',
        (dbtConnectionType) => {
            test('accepts a deploy that does not say it is complete and saves it on the plain path', async () => {
                const { deploy, projectModel, prepareSourceDeploy } = setup({
                    individualDbtSourceCompile: true,
                    dbtConnectionType,
                });
                const explores = [
                    deployedExplore('orders'),
                    deployedExplore('customers'),
                ];

                await expect(deploy(undefined, explores)).resolves.toBe('job');

                expect(projectModel.saveExploresToCache).toHaveBeenCalledWith(
                    'project',
                    [
                        expect.objectContaining({
                            tables: expect.objectContaining({
                                orders: expect.objectContaining({
                                    dbtSourceUuid: 'first',
                                }),
                            }),
                        }),
                        expect.objectContaining({
                            tables: expect.objectContaining({
                                customers: expect.objectContaining({
                                    dbtSourceUuid: 'first',
                                }),
                            }),
                        }),
                    ],
                    undefined,
                    undefined,
                    ...(dbtConnectionType === DbtProjectType.NONE
                        ? []
                        : [undefined, expect.any(Function)]),
                );
                expect(prepareSourceDeploy).not.toHaveBeenCalled();
            });

            test('accepts a partial deploy and keeps the explores it does not send', async () => {
                const { deploy, projectModel, prepareSourceDeploy } = setup({
                    individualDbtSourceCompile: true,
                    dbtConnectionType,
                });
                const explores = [deployedExplore('orders')];

                await expect(deploy(false, explores, ['orders'])).resolves.toBe(
                    'job',
                );

                expect(projectModel.saveExploresToCache).toHaveBeenCalledWith(
                    'project',
                    [
                        expect.objectContaining({
                            tables: expect.objectContaining({
                                orders: expect.objectContaining({
                                    dbtSourceUuid: 'first',
                                }),
                            }),
                        }),
                    ],
                    false,
                    ['orders'],
                    ...(dbtConnectionType === DbtProjectType.NONE
                        ? []
                        : [undefined, expect.any(Function)]),
                );
                expect(prepareSourceDeploy).not.toHaveBeenCalled();
            });

            test('still saves a complete deploy through the saved explore names', async () => {
                const { deploy, projectModel, prepareSourceDeploy } = setup({
                    individualDbtSourceCompile: true,
                    dbtConnectionType,
                });

                await deploy(true, [deployedExplore('orders')]);

                expect(prepareSourceDeploy).toHaveBeenCalledOnce();
                expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
            });
        },
    );

    test.each(ownConnections)(
        'own connection %s, flag off: still refuses a deploy that is not complete',
        async (dbtConnectionType) => {
            const { deploy, projectModel } = setup({
                individualDbtSourceCompile: false,
                dbtConnectionType,
            });

            await expect(
                deploy(false, [deployedExplore('orders')], ['orders']),
            ).rejects.toThrow(new ParameterError(incompleteDeployRefusal));
            await expect(
                deploy(undefined, [deployedExplore('orders')]),
            ).rejects.toThrow(new ParameterError(incompleteDeployRefusal));
            expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
        },
    );

    test('flag on: still refuses a deploy that is not complete while the project has another source', async () => {
        const { deploy, projectModel } = setup({
            individualDbtSourceCompile: true,
            dbtConnectionType: DbtProjectType.GITHUB,
            hasAdditionalSources: true,
        });

        await expect(
            deploy(false, [deployedExplore('orders')], ['orders']),
        ).rejects.toThrow(new ParameterError(incompleteDeployRefusal));
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
    });

    test('flag on: still refuses a deploy that is not complete to a project with multiple connections', async () => {
        const { deploy, projectModel } = setup({
            individualDbtSourceCompile: true,
            dbtConnectionType: DbtProjectType.GITHUB,
            connectionRoute: 'multi',
        });

        await expect(
            deploy(undefined, [deployedExplore('orders')]),
        ).rejects.toThrow(new ParameterError(incompleteDeployRefusal));
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
    });

    test('flag on: still refuses a deploy that is not complete when a saved explore name differs from its model name', async () => {
        const { deploy, projectModel } = setup({
            individualDbtSourceCompile: true,
            dbtConnectionType: DbtProjectType.NONE,
            savedModelNames: null,
        });

        await expect(
            deploy(false, [deployedExplore('orders')], ['orders']),
        ).rejects.toThrow(new ParameterError(incompleteDeployRefusal));
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
    });

    test.each([
        ['a partial deploy', false, ['orders', 'refunds']],
        ['a deploy that does not say it is complete', undefined, undefined],
    ])(
        'flag on: still refuses %s that brings a model with no saved explore name',
        async (_label, complete, dbtModelNames) => {
            const { deploy, projectModel } = setup({
                individualDbtSourceCompile: true,
                dbtConnectionType: DbtProjectType.NONE,
            });

            await expect(
                deploy(
                    complete,
                    [deployedExplore('orders'), deployedExplore('refunds')],
                    dbtModelNames,
                ),
            ).rejects.toThrow(new ParameterError(incompleteDeployRefusal));
            expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
        },
    );

    test('flag on: accepts a deploy that leaves out a model with a saved explore name', async () => {
        const { deploy, projectModel } = setup({
            individualDbtSourceCompile: true,
            dbtConnectionType: DbtProjectType.NONE,
        });
        const explores = [deployedExplore('customers')];

        await expect(deploy(undefined, explores)).resolves.toBe('job');

        expect(projectModel.saveExploresToCache).toHaveBeenCalledWith(
            'project',
            [
                expect.objectContaining({
                    tables: expect.objectContaining({
                        customers: expect.objectContaining({
                            dbtSourceUuid: 'first',
                        }),
                    }),
                }),
            ],
            undefined,
            undefined,
        );
    });
});

describe('source ownership of partial CLI deploys', () => {
    test.each([true, false])(
        'stamps a partial deploy to a new CLI project only when individual compile is %s',
        async (individualDbtSourceCompile) => {
            const { deploy, projectModel } = setup({
                individualDbtSourceCompile,
                dbtConnectionType: DbtProjectType.NONE,
                hasAllocations: false,
            });
            const orders = deployedExplore('orders');
            orders.dbtModelIdentity = {
                sourceUuid: null,
                sourceName: null,
                packageName: 'core',
                uniqueId: 'model.core.orders',
                modelName: 'orders',
            };

            await expect(deploy(false, [orders], ['orders'])).resolves.toBe(
                'job',
            );

            const [saved] = projectModel.saveExploresToCache.mock.calls[0][1];
            if (individualDbtSourceCompile) {
                expect(saved.tables?.orders.dbtSourceUuid).toBe('first');
                expect(saved.dbtModelIdentity?.sourceUuid).toBe('first');
            } else {
                expect(saved).toEqual(orders);
                expect(
                    projectModel.getDbtSourceIdentity,
                ).not.toHaveBeenCalled();
            }
        },
    );

    test('refuses a named partial deploy before the first allocation', async () => {
        const { deploy, projectModel } = setup({
            individualDbtSourceCompile: true,
            dbtConnectionType: DbtProjectType.NONE,
            hasAdditionalSources: true,
            hasAllocations: false,
        });

        await expect(
            deploy(false, [deployedExplore('orders')], ['orders'], 'finance'),
        ).rejects.toThrow(incompleteDeployRefusal);
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
    });

    test('refuses an unnamed partial deploy to several sources before the first allocation', async () => {
        const { deploy, projectModel } = setup({
            individualDbtSourceCompile: true,
            dbtConnectionType: DbtProjectType.NONE,
            hasAdditionalSources: true,
            hasAllocations: false,
        });

        await expect(
            deploy(false, [deployedExplore('orders')], ['orders']),
        ).rejects.toThrow(incompleteDeployRefusal);
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
    });

    test('keeps the legacy response for named partial deploys with the flag off', async () => {
        const { deploy } = setup({
            individualDbtSourceCompile: false,
            dbtConnectionType: DbtProjectType.NONE,
            hasAdditionalSources: true,
            hasAllocations: false,
        });

        await expect(
            deploy(false, [deployedExplore('orders')], ['orders'], 'finance'),
        ).resolves.toBe('job');
    });

    test.each([null, 'first'])(
        'a later complete deploy with source %s can identify an explore saved by a partial deploy',
        async (sourceUuid) => {
            const { deploy, projectModel, hasSources, prepareSourceDeploy } =
                setup({
                    individualDbtSourceCompile: true,
                    dbtConnectionType: DbtProjectType.NONE,
                });
            await deploy(false, [deployedExplore('orders')], ['orders']);
            const saved = projectModel.saveExploresToCache.mock.calls[0][1];
            projectModel.getAllExploresFromCache.mockResolvedValue({
                orders: saved[0],
            });
            hasSources.mockResolvedValue(true);

            await expect(
                deploy(
                    true,
                    [deployedExplore('orders')],
                    undefined,
                    sourceUuid,
                ),
            ).resolves.toBe('job');
            expect(prepareSourceDeploy).toHaveBeenCalledWith(
                expect.objectContaining({ projectDbtSourceUuid: 'first' }),
            );
        },
    );
});

describe('first CLI deploy with legacy explores from several sources', () => {
    const setupLegacy = (individualDbtSourceCompile = true) => {
        const fixture = setup({
            individualDbtSourceCompile,
            dbtConnectionType: DbtProjectType.GITHUB,
            hasAdditionalSources: true,
            hasAllocations: false,
        });
        const saved = (
            name: string,
            sourceName: string,
            packageName: string,
        ) => {
            const explore = deployedExplore(name);
            explore.tables[name].dbtSourceName = sourceName;
            explore.tables[name].dbtPackageName = packageName;
            return explore;
        };
        fixture.projectModel.getAllExploresFromCache.mockResolvedValue({
            orders: saved('orders', 'core', 'core'),
            customers: saved('customers', 'core', 'core'),
            payments: saved('payments', 'finance', 'finance_models'),
        });
        return fixture;
    };

    test('accepts a full deploy of the first source without a refresh', async () => {
        const { deploy, prepareSourceDeploy } = setupLegacy();

        await expect(
            deploy(true, [
                deployedExplore('orders'),
                deployedExplore('customers'),
            ]),
        ).resolves.toBe('job');
        expect(prepareSourceDeploy).toHaveBeenCalledWith(
            expect.objectContaining({ projectDbtSourceUuid: 'first' }),
        );
    });

    test('keeps the legacy full deploy refusal with the flag off', async () => {
        const { deploy, prepareSourceDeploy } = setupLegacy(false);

        await expect(deploy(true, [deployedExplore('orders')])).rejects.toThrow(
            'the saved explores do not identify their dbt source',
        );
        expect(prepareSourceDeploy).not.toHaveBeenCalled();
    });

    test.each([true, false])(
        'accepts a partial deploy of an existing first-source explore with the flag %s',
        async (individualDbtSourceCompile) => {
            const { deploy, projectModel } = setupLegacy(
                individualDbtSourceCompile,
            );
            const orders = deployedExplore('orders');

            await expect(deploy(false, [orders], ['orders'])).resolves.toBe(
                'job',
            );
            const [, saved, complete, modelNames] =
                projectModel.saveExploresToCache.mock.calls[0];
            expect(saved).toHaveLength(1);
            expect(saved[0].tables?.orders.dbtSourceUuid).toBe(
                individualDbtSourceCompile ? 'first' : undefined,
            );
            expect(complete).toBe(false);
            expect(modelNames).toBeUndefined();
        },
    );

    test('asks for a complete deploy when a partial deploy cannot identify the first source', async () => {
        const { deploy, projectModel } = setupLegacy();
        const unknownOwner = deployedExplore('payments');
        unknownOwner.tables.payments.dbtSourceName = 'old_source_name';
        projectModel.getAllExploresFromCache.mockResolvedValue({
            orders: deployedExplore('orders'),
            payments: unknownOwner,
        });

        await expect(
            deploy(false, [deployedExplore('orders')], ['orders']),
        ).rejects.toThrow(
            'This project has several sources. Run the deploy without --select',
        );
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
    });
});
