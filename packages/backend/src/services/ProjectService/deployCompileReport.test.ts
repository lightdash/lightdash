import {
    DbtProjectType,
    FeatureFlags,
    ProjectType,
    WarehouseTypes,
    type Explore,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { ProjectService } from './ProjectService';
import { validExplore } from './ProjectService.mock';

const deployedExplore = (name: string): Explore => ({
    ...validExplore,
    name,
    baseTable: name,
    tables: { [name]: { ...validExplore.tables.a, name } },
});

const setup = (connectionRoute: 'single' | 'multi') => {
    const saved = vi.fn(async (_args: Record<string, unknown>) => 'job');
    const getFlag = vi.fn(
        async ({ featureFlagId }: { featureFlagId: string }) => ({
            id: featureFlagId,
            enabled: featureFlagId === FeatureFlags.IndividualDbtSourceCompile,
        }),
    );
    const service = new ProjectService({
        lightdashConfig: lightdashConfigMock,
        projectModel: {
            getConnectionRoute: vi.fn().mockResolvedValue(connectionRoute),
            getSummary: vi.fn().mockResolvedValue({
                projectUuid: 'project',
                organizationUuid: 'organization',
                type: ProjectType.DEFAULT,
            }),
            get: vi.fn().mockResolvedValue({
                organizationUuid: 'organization',
                dbtConnection: { type: DbtProjectType.NONE },
            }),
            hasExploreNameAllocations: vi.fn().mockResolvedValue(false),
            assertSourceDeployOwnership: vi.fn(),
            getDbtSourceIdentity: vi.fn().mockResolvedValue({
                dbtSourceUuid: 'first',
                dbtSourceName: 'core',
            }),
            getAllExploresFromCache: vi.fn().mockResolvedValue({}),
            getLegacyPrimaryExploreNames: vi.fn().mockResolvedValue([]),
            getWarehouseCredentialsForBinding: vi.fn().mockResolvedValue({
                type: WarehouseTypes.POSTGRES,
                dbname: 'warehouse',
            }),
            getPrimaryDbtSourceBinding: vi.fn().mockResolvedValue(null),
            getDeploySourcePresence: vi.fn().mockResolvedValue('present'),
        },
        projectDbtSourcesModel: {
            hasSources: vi.fn().mockResolvedValue(connectionRoute === 'multi'),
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
            get: getFlag,
        },
    } as unknown as ConstructorParameters<typeof ProjectService>[0]);
    Object.assign(service.multiConnectionCompiler, {
        prepareSourceDeploy: vi.fn().mockResolvedValue({
            deployedSource: {
                sourceUuid: 'finance-source',
                sourceName: 'finance',
            },
        }),
    });
    vi.spyOn(
        service as unknown as {
            getConnectionStagedWriteChecks: () => unknown[];
        },
        'getConnectionStagedWriteChecks',
    ).mockReturnValue([]);
    vi.spyOn(
        service as unknown as {
            saveExploresAndIndexCatalog: typeof saved;
        },
        'saveExploresAndIndexCatalog',
    ).mockImplementation(saved);
    return { service, saved, getFlag };
};

describe('the deploy that the compile log records', () => {
    test('names the source of a deploy that was named with --source', async () => {
        const { service, saved } = setup('multi');

        await service.saveDeployExplores({
            userUuid: 'user',
            projectUuid: 'project',
            explores: [deployedExplore('refunds')],
            compilationSource: 'cli_deploy',
            complete: true,
            cliVersion: '0.2100.0',
            cliDeploy: { sourceUuid: 'finance-source', target: null },
        });

        expect(saved).toHaveBeenCalledWith(
            expect.objectContaining({
                cliVersion: '0.2100.0',
                deploy: {
                    sourceUuid: 'finance-source',
                    sourceName: 'finance',
                    selection: 'named',
                    complete: true,
                },
            }),
        );
    });

    test('says whether a deploy to a project with one source was complete', async () => {
        const { service, saved } = setup('single');

        await service.saveDeployExplores({
            userUuid: 'user',
            projectUuid: 'project',
            explores: [deployedExplore('orders')],
            compilationSource: 'cli_deploy',
            cliDeploy: { sourceUuid: null, target: null },
        });

        expect(saved).toHaveBeenCalledWith(
            expect.objectContaining({ deploy: { complete: false } }),
        );
    });

    test('uses the deploy flag value when a CLI-only project needs source selection advice', async () => {
        const { service, getFlag } = setup('multi');

        await expect(
            service.saveDeployExplores({
                userUuid: 'user',
                projectUuid: 'project',
                explores: [],
                compilationSource: 'cli_deploy',
                complete: true,
                cliDeploy: { sourceUuid: null, target: null },
            }),
        ).rejects.toThrow('the upload contains no explores');

        expect(
            getFlag.mock.calls.filter(
                ([{ featureFlagId }]) =>
                    featureFlagId === FeatureFlags.IndividualDbtSourceCompile,
            ),
        ).toHaveLength(1);
    });
});
