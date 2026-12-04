import {
    DbtProjectType,
    FeatureFlags,
    ParameterError,
    ProjectType,
    type Explore,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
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
        },
    },
});

type ProjectState = {
    individualDbtSourceCompile: boolean;
    dbtConnectionType: DbtProjectType;
    connectionRoute?: 'single' | 'multi';
    hasAdditionalSources?: boolean;
    savedModelNames?: ReadonlySet<string> | null;
};

const setup = ({
    individualDbtSourceCompile,
    dbtConnectionType,
    connectionRoute = 'single',
    hasAdditionalSources = false,
    savedModelNames = new Set(['orders', 'customers']),
}: ProjectState) => {
    const projectModel = {
        getConnectionRoute: vi.fn().mockResolvedValue(connectionRoute),
        getDbtSourceIdentity: vi.fn().mockResolvedValue({
            dbtSourceUuid: 'first',
            dbtSourceName: 'core',
        }),
        getPrimaryDbtSourceBinding: vi.fn().mockResolvedValue(null),
        hasExploreNameAllocations: vi.fn().mockResolvedValue(true),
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
            .fn()
            .mockResolvedValue({ cachedExploreUuids: [] }),
    };
    const hasSources = vi.fn().mockResolvedValue(hasAdditionalSources);
    const service = new ProjectService({
        lightdashConfig: lightdashConfigMock,
        projectModel,
        projectDbtSourcesModel: {
            hasSources,
            getSourcesWithBindings: vi.fn().mockResolvedValue([]),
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
    ) =>
        service.saveDeployExplores({
            userUuid: 'user',
            projectUuid: 'project',
            explores,
            compilationSource: 'cli_deploy',
            complete,
            dbtModelNames,
            cliDeploy: { sourceUuid: null, target: null },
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
                    explores,
                    undefined,
                    undefined,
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
                    explores,
                    false,
                    ['orders'],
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
            explores,
            undefined,
            undefined,
        );
    });
});
