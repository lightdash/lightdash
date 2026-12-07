import {
    ConflictError,
    FeatureFlags,
    ProjectType,
    WarehouseTypes,
    type Explore,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { type ExploreNaming } from '../../models/ProjectModel/exploreNameAllocation';
import { type ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { ProjectService } from './ProjectService';
import { validExplore } from './ProjectService.mock';

const deployedExplore = (name: string, sourceUuid?: string): Explore => ({
    ...validExplore,
    name,
    baseTable: name,
    tables: {
        [name]: {
            ...validExplore.tables.a,
            name,
            dbtPackageName: 'finance',
            database: 'warehouse',
            ...(sourceUuid ? { dbtSourceUuid: sourceUuid } : {}),
        },
    },
});

const presenceReads = (atStart: string, inTransaction: string) => {
    const trx = { isTransaction: true };
    const read = vi.fn(
        async (_projectUuid: string, _sourceUuid: string, database?: unknown) =>
            database === trx ? inTransaction : atStart,
    );
    return { trx, read };
};

const setup = ({
    individualDbtSourceCompile,
    sourceUuid,
    hasAdditionalSources = true,
    connectionRoute = 'multi',
    atStart,
    inTransaction,
    namingError,
}: {
    individualDbtSourceCompile: boolean;
    sourceUuid: string | null;
    hasAdditionalSources?: boolean;
    connectionRoute?: 'single' | 'multi';
    atStart: string;
    inTransaction: string;
    namingError?: ConflictError;
}) => {
    const { trx, read } = presenceReads(atStart, inTransaction);
    const published = vi.fn();
    const projectModel = {
        getConnectionRoute: vi.fn().mockResolvedValue(connectionRoute),
        hasExploreNameAllocations: vi.fn().mockResolvedValue(false),
        saveExploresToCache: vi.fn<ProjectModel['saveExploresToCache']>(
            async (
                _projectUuid,
                explores,
                _complete,
                _dbtModelNames,
                _version,
                beforeWrite,
            ) => {
                await beforeWrite?.(trx as never, explores);
                published();
                return { cachedExploreUuids: [] };
            },
        ),
        getSummary: vi.fn().mockResolvedValue({
            projectUuid: 'project',
            organizationUuid: 'organization',
            type: ProjectType.DEFAULT,
        }),
        getDbtSourceIdentity: vi.fn().mockResolvedValue({
            dbtSourceUuid: 'first',
            dbtSourceName: 'core',
        }),
        getAllExploresFromCache: vi.fn().mockResolvedValue({
            refunds: deployedExplore('refunds', 'finance-source'),
            orders: deployedExplore('orders', 'first'),
        }),
        getLegacyPrimaryExploreNames: vi.fn().mockResolvedValue([]),
        getWarehouseCredentialsForBinding: vi.fn().mockResolvedValue({
            type: WarehouseTypes.POSTGRES,
            dbname: 'warehouse',
        }),
        getPrimaryDbtSourceBinding: vi.fn().mockResolvedValue(null),
        assertSourceDeployOwnership: vi.fn(),
        getDeploySourcePresence: read,
    };
    const service = new ProjectService({
        lightdashConfig: lightdashConfigMock,
        projectModel,
        projectDbtSourcesModel: {
            hasSources: vi.fn().mockResolvedValue(hasAdditionalSources),
            getSourcesWithBindings: vi.fn().mockResolvedValue([
                {
                    projectDbtSourceUuid: 'finance-source',
                    name: 'finance',
                    warehouseConnectionUuid: null,
                    warehouseLocation: { database: null, schema: null },
                },
            ]),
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
    Object.assign(service.multiConnectionCompiler, {
        prepareSourceDeploy: vi
            .fn()
            .mockResolvedValue(
                namingError === undefined ? {} : { naming: { warnings: [] } },
            ),
        save: vi.fn(
            async (
                _projectUuid: string,
                { naming }: { naming?: ExploreNaming },
                ...checks: ((trx: unknown, saveUuid: string) => unknown)[]
            ) => {
                await naming?.beforeAllocate?.(trx as never, 'save');
                if (namingError) throw namingError;
                await checks.reduce<Promise<unknown>>(
                    (previous, check) =>
                        previous.then(() => check(trx, 'save')),
                    Promise.resolve(),
                );
                published();
                return { cachedExploreUuids: [] };
            },
        ),
    });
    vi.spyOn(
        service as unknown as {
            getConnectionStagedWriteChecks: () => unknown[];
        },
        'getConnectionStagedWriteChecks',
    ).mockReturnValue([]);
    vi.spyOn(
        service as unknown as {
            saveExploresAndIndexCatalog: (args: {
                saveExplores: (summary: { add: () => void }) => unknown;
            }) => Promise<string>;
        },
        'saveExploresAndIndexCatalog',
    ).mockImplementation(async ({ saveExplores }) => {
        await saveExplores({ add: vi.fn() });
        return 'job';
    });
    const deploy = () =>
        service.saveDeployExplores({
            userUuid: 'user',
            projectUuid: 'project',
            explores: [
                deployedExplore(
                    sourceUuid === 'finance-source' ? 'refunds' : 'orders',
                ),
            ],
            compilationSource: 'cli_deploy',
            complete: true,
            cliDeploy: { sourceUuid, target: null },
        });
    return { deploy, published, read, trx };
};

const removedWhileDeploying =
    'The source of this deploy was removed while the deploy ran. The deploy was not saved and nothing in the project changed.';

describe('a deploy whose source is removed while it runs', () => {
    test('rolls back when another source is removed before publication', async () => {
        const { deploy, published } = setup({
            individualDbtSourceCompile: true,
            sourceUuid: 'finance-source',
            atStart: 'other_source',
            inTransaction: 'missing',
        });

        await expect(deploy()).rejects.toThrow(
            new ConflictError(removedWhileDeploying),
        );
        expect(published).not.toHaveBeenCalled();
    });

    test('reports a removed source before validating joined names', async () => {
        const { deploy, published } = setup({
            individualDbtSourceCompile: true,
            sourceUuid: 'finance-source',
            atStart: 'other_source',
            inTransaction: 'missing',
            namingError: new ConflictError(
                'Cannot resolve joined model "orders"',
            ),
        });

        await expect(deploy()).rejects.toThrow(removedWhileDeploying);
        expect(published).not.toHaveBeenCalled();
    });

    test('rolls back when the first source loses its dbt connection before publication', async () => {
        const { deploy, published } = setup({
            individualDbtSourceCompile: true,
            sourceUuid: 'first',
            atStart: 'first_source_with_dbt_connection',
            inTransaction: 'first_source_without_dbt_connection',
        });

        await expect(deploy()).rejects.toThrow(
            new ConflictError(removedWhileDeploying),
        );
        expect(published).not.toHaveBeenCalled();
    });

    test('reads the source again inside the publication transaction', async () => {
        const { deploy, published, read, trx } = setup({
            individualDbtSourceCompile: true,
            sourceUuid: 'finance-source',
            atStart: 'other_source',
            inTransaction: 'other_source',
        });

        await deploy();

        expect(read).toHaveBeenNthCalledWith(1, 'project', 'finance-source');
        expect(read).toHaveBeenNthCalledWith(
            2,
            'project',
            'finance-source',
            trx,
        );
        expect(published).toHaveBeenCalledOnce();
    });

    test('keeps a deploy to a first source that gets a dbt connection while it runs', async () => {
        const { deploy, published } = setup({
            individualDbtSourceCompile: true,
            sourceUuid: 'first',
            atStart: 'first_source_without_dbt_connection',
            inTransaction: 'first_source_with_dbt_connection',
        });

        await deploy();

        expect(published).toHaveBeenCalledOnce();
    });

    test('does not read the source when the flag is off', async () => {
        const { deploy, published, read } = setup({
            individualDbtSourceCompile: false,
            sourceUuid: 'finance-source',
            atStart: 'other_source',
            inTransaction: 'missing',
        });

        await deploy();

        expect(read).not.toHaveBeenCalled();
        expect(published).toHaveBeenCalledOnce();
    });
});

describe.each(['single', 'multi'] as const)(
    'a deploy to its only source on a %s connection route',
    (connectionRoute) => {
        test('rejects publication after removal of the only source', async () => {
            const { deploy, published } = setup({
                individualDbtSourceCompile: true,
                sourceUuid: null,
                hasAdditionalSources: false,
                connectionRoute,
                atStart: 'first_source_with_dbt_connection',
                inTransaction: 'first_source_without_dbt_connection',
            });

            await expect(deploy()).rejects.toThrow(removedWhileDeploying);
            expect(published).not.toHaveBeenCalled();
        });
    },
);
