import { ParameterError, WarehouseTypes } from '@lightdash/common';
import { resolveCliDeploySource } from './cliDeploy';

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
    const deployTo = (database: string) =>
        resolveCliDeploySource(models, 'project', {
            sourceUuid: 'first',
            target: { database },
        });
    return { models, deployTo };
};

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

    test('keeps the original connection check when the flag is off', async () => {
        const { deployTo } = setup({
            individualDbtSourceCompile: false,
            firstSourceBinding: 'finance-connection',
        });

        await expect(deployTo('original_db')).resolves.toBe('first');
    });
});
