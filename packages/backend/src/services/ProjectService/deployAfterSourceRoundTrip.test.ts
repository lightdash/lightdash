import {
    DbtProjectType,
    ParameterError,
    ProjectType,
    type Explore,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { ProjectService } from './ProjectService';
import { validExplore } from './ProjectService.mock';

const multiConnectionRefusal =
    'A deploy to a project with multiple connections must send every explore of its dbt source';

const multiSourceRefusal =
    'A deploy to a project with more than one source must send every explore of its source. Deploy without --select, with a current Lightdash CLI.';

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
    dbtConnectionType: DbtProjectType;
    connectionRoute?: 'single' | 'multi';
    hasAdditionalSources?: boolean;
    hasSavedNames?: boolean;
    savedModelNames?: ReadonlySet<string> | null;
};

const setup = ({
    dbtConnectionType,
    connectionRoute = 'single',
    hasAdditionalSources = false,
    hasSavedNames = true,
    savedModelNames = new Set(['orders', 'customers']),
}: ProjectState) => {
    const projectModel = {
        getConnectionRoute: vi.fn().mockResolvedValue(connectionRoute),
        hasExploreNameAllocations: vi.fn().mockResolvedValue(hasSavedNames),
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

const ownConnections = [DbtProjectType.GITHUB, DbtProjectType.NONE];

describe('a deploy to a project that has one source again after a source was added, refreshed and removed', () => {
    describe.each(ownConnections)('own connection %s', (dbtConnectionType) => {
        test('accepts a deploy that does not say it is complete and saves it on the plain path', async () => {
            const { deploy, projectModel, prepareSourceDeploy } = setup({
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
                dbtConnectionType,
            });

            await deploy(true, [deployedExplore('orders')]);

            expect(prepareSourceDeploy).toHaveBeenCalledOnce();
            expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
            expect(
                projectModel.getPlainPrimaryExploreModelNames,
            ).not.toHaveBeenCalled();
        });
    });

    test('still refuses a deploy that is not complete while the project has another source, and names the sources', async () => {
        const { deploy, projectModel } = setup({
            dbtConnectionType: DbtProjectType.GITHUB,
            hasAdditionalSources: true,
        });

        await expect(
            deploy(false, [deployedExplore('orders')], ['orders']),
        ).rejects.toThrow(new ParameterError(multiSourceRefusal));
        await expect(
            deploy(undefined, [deployedExplore('orders')]),
        ).rejects.toThrow(new ParameterError(multiSourceRefusal));
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
    });

    test('still refuses a deploy that is not complete to a project with multiple connections', async () => {
        const { deploy, projectModel } = setup({
            dbtConnectionType: DbtProjectType.GITHUB,
            connectionRoute: 'multi',
            hasAdditionalSources: true,
        });

        await expect(
            deploy(undefined, [deployedExplore('orders')]),
        ).rejects.toThrow(new ParameterError(multiConnectionRefusal));
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
        expect(
            projectModel.getPlainPrimaryExploreModelNames,
        ).not.toHaveBeenCalled();
    });

    test('still refuses a deploy that is not complete when a saved explore name differs from its model name', async () => {
        const { deploy, projectModel } = setup({
            dbtConnectionType: DbtProjectType.GITHUB,
            savedModelNames: null,
        });

        await expect(
            deploy(false, [deployedExplore('orders')], ['orders']),
        ).rejects.toThrow(new ParameterError(multiConnectionRefusal));
        expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
    });

    test.each([
        ['a partial deploy', false, ['orders', 'refunds']],
        ['a deploy that does not say it is complete', undefined, undefined],
    ])(
        'still refuses %s that brings a model with no saved explore name',
        async (_label, complete, dbtModelNames) => {
            const { deploy, projectModel } = setup({
                dbtConnectionType: DbtProjectType.GITHUB,
            });

            await expect(
                deploy(
                    complete,
                    [deployedExplore('orders'), deployedExplore('refunds')],
                    dbtModelNames,
                ),
            ).rejects.toThrow(new ParameterError(multiConnectionRefusal));
            expect(projectModel.saveExploresToCache).not.toHaveBeenCalled();
        },
    );

    test('accepts a deploy that leaves out a model with a saved explore name', async () => {
        const { deploy, projectModel } = setup({
            dbtConnectionType: DbtProjectType.GITHUB,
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

describe('a deploy to a project with no saved explore names', () => {
    test.each([true, false, undefined])(
        'with complete %s uses the plain path and runs no new reads',
        async (complete) => {
            const { deploy, projectModel, hasSources } = setup({
                dbtConnectionType: DbtProjectType.GITHUB,
                hasSavedNames: false,
            });

            await expect(
                deploy(complete, [deployedExplore('orders')]),
            ).resolves.toBe('job');

            expect(projectModel.saveExploresToCache).toHaveBeenCalledOnce();
            expect(hasSources).toHaveBeenCalledTimes(complete === true ? 1 : 0);
            expect(
                projectModel.getPlainPrimaryExploreModelNames,
            ).not.toHaveBeenCalled();
        },
    );
});
