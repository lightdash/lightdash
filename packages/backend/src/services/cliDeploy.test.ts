import { ParameterError, WarehouseTypes } from '@lightdash/common';
import { resolveCliDeploySource } from './cliDeploy';
import { MultiConnectionCompiler } from './MultiConnectionCompiler/MultiConnectionCompiler';

const setup = ({
    individualDbtSourceCompile,
    firstSourceBinding,
}: {
    individualDbtSourceCompile: boolean;
    firstSourceBinding: string | null;
}) => {
    const models = {
        projectModel: {
            getDbtSourceIdentity: vi.fn().mockResolvedValue({
                dbtSourceUuid: 'first',
                dbtSourceName: 'core',
            }),
            getWarehouseCredentialsForBinding: vi.fn().mockResolvedValue({
                type: WarehouseTypes.POSTGRES,
                dbname: 'original_db',
            }),
            getPrimaryDbtSourceBinding: vi
                .fn()
                .mockResolvedValue(firstSourceBinding),
        },
        projectDbtSourcesModel: {
            getSourcesWithBindings: vi.fn().mockResolvedValue([]),
        },
        warehouseConnectionModel: {
            getProject: vi.fn().mockResolvedValue({ projectUuid: 'project' }),
            list: vi.fn().mockResolvedValue([
                {
                    warehouseConnectionUuid: 'original',
                    name: 'Original',
                    isOriginal: true,
                },
                {
                    warehouseConnectionUuid: 'finance-connection',
                    name: 'Finance warehouse',
                    isOriginal: false,
                },
            ]),
            getCredentials: vi.fn().mockResolvedValue({
                type: WarehouseTypes.POSTGRES,
                dbname: 'finance_db',
            }),
        },
        isIndividualDbtSourceCompileEnabled: vi
            .fn()
            .mockResolvedValue(individualDbtSourceCompile),
    };
    const deployTo = (database: string, sourceUuid: string | null = 'first') =>
        resolveCliDeploySource(models, 'project', {
            sourceUuid,
            target: { database },
        });
    const compiler = new MultiConnectionCompiler({
        projectModel: models.projectModel,
        projectDbtSourcesModel: models.projectDbtSourcesModel,
        warehouseClientFactory: {},
        warehouseConnectionCompileModel: {},
    } as unknown as ConstructorParameters<typeof MultiConnectionCompiler>[0]);
    const writtenConnection = async (sourceUuid: string | null) =>
        (
            await compiler.prepareSourceDeploy({
                projectUuid: 'project',
                projectDbtSourceUuid: sourceUuid,
                explores: [],
            })
        ).bindingOf('orders');
    return { models, deployTo, writtenConnection };
};

describe('a deploy checks the dbt target on the connection that it writes to', () => {
    describe.each([
        { flag: 'on', individualDbtSourceCompile: true },
        { flag: 'off', individualDbtSourceCompile: false },
    ])('with the flag $flag', ({ individualDbtSourceCompile }) => {
        describe.each([
            { deploy: 'with no --source', sourceUuid: null },
            {
                deploy: 'with --source of the first source',
                sourceUuid: 'first',
            },
        ])('$deploy', ({ sourceUuid }) => {
            test('accepts a target on the bound connection and writes there', async () => {
                const { deployTo, writtenConnection } = setup({
                    individualDbtSourceCompile,
                    firstSourceBinding: 'finance-connection',
                });

                await expect(deployTo('finance_db', sourceUuid)).resolves.toBe(
                    'first',
                );
                await expect(writtenConnection(sourceUuid)).resolves.toBe(
                    'finance-connection',
                );
            });

            test('refuses a target on the original connection', async () => {
                const { deployTo } = setup({
                    individualDbtSourceCompile,
                    firstSourceBinding: 'finance-connection',
                });

                await expect(
                    deployTo('original_db', sourceUuid),
                ).rejects.toThrow(
                    new ParameterError(
                        'The dbt target compiles against database original_db, but the deploy goes to the connection "Finance warehouse", which points at finance_db. Check the dbt target and the source\'s warehouse connection in project settings.',
                    ),
                );
            });

            test('checks and writes on the original connection when the first source has no other binding', async () => {
                const { models, deployTo, writtenConnection } = setup({
                    individualDbtSourceCompile,
                    firstSourceBinding: null,
                });

                await deployTo('original_db', sourceUuid);
                await expect(writtenConnection(sourceUuid)).resolves.toBe(null);
                expect(
                    models.warehouseConnectionModel.getCredentials,
                ).not.toHaveBeenCalled();
            });
        });
    });
});

describe('a deploy to a first source bound to another connection', () => {
    test('checks the dbt target against the bound connection', async () => {
        const { models, deployTo } = setup({
            individualDbtSourceCompile: true,
            firstSourceBinding: 'finance-connection',
        });

        await expect(deployTo('finance_db')).resolves.toBe('first');
        expect(
            models.warehouseConnectionModel.getCredentials,
        ).toHaveBeenCalledWith(
            { projectUuid: 'project' },
            'finance-connection',
        );
    });

    test('refuses a dbt target for the original connection', async () => {
        const { deployTo } = setup({
            individualDbtSourceCompile: true,
            firstSourceBinding: 'finance-connection',
        });

        await expect(deployTo('original_db')).rejects.toThrow(
            new ParameterError(
                'The dbt target compiles against database original_db, but the deploy goes to the connection "Finance warehouse", which points at finance_db. Check the dbt target and the source\'s warehouse connection in project settings.',
            ),
        );
    });

    test('checks the original connection when the first source has no other binding', async () => {
        const { models, deployTo } = setup({
            individualDbtSourceCompile: true,
            firstSourceBinding: null,
        });

        await expect(deployTo('original_db')).resolves.toBe('first');
        expect(
            models.isIndividualDbtSourceCompileEnabled,
        ).not.toHaveBeenCalled();
    });
});
