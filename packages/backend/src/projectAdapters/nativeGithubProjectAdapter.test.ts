import {
    DbtProjectType,
    SupportedDbtVersions,
    WarehouseTypes,
    type DbtGithubProjectConfig,
    type DbtProjectConfig,
} from '@lightdash/common';
import fs from 'fs/promises';
import path from 'path';
import { simpleGit } from 'simple-git';
import { getInstallationToken } from '../clients/github/Github';
import { DbtCliClient } from '../dbt/dbtCliClient';
import { toDbtTarget } from '../dbt/targets';
import { warehouseClientMock } from '../utils/QueryBuilder/MetricQueryBuilder.mock';
import { DbtBitBucketProjectAdapter } from './dbtBitBucketProjectAdapter';
import { DbtGithubProjectAdapter } from './dbtGithubProjectAdapter';
import { GitRepository } from './gitRepository';
import { NativeGitProjectAdapter } from './nativeGitProjectAdapter';
import { projectAdapterFromConfig } from './projectAdapter';

vi.mock('simple-git');
vi.mock('../clients/github/Github', () => ({ getInstallationToken: vi.fn() }));
vi.mock('@lightdash/warehouses', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@lightdash/warehouses')>()),
    warehouseClientFromCredentials: vi.fn(() => warehouseClientMock),
}));
vi.mock('../dbt/dbtCliClient');

const modelYaml = `type: model
name: orders
sql_from: public.orders
dimensions:
  - name: id
    type: number
    sql: id
`;

describe('native GitHub server compilation', () => {
    const clone = vi.fn();
    const pull = vi.fn();
    const env = vi.fn();
    const connection: DbtGithubProjectConfig = {
        type: DbtProjectType.GITHUB,
        semanticLayer: 'lightdash',
        authorization_method: 'installation_id',
        installation_id: '123',
        repository: 'org/native',
        branch: 'preview/change',
        project_sub_path: 'analytics',
    };
    const createAdapter = (config: DbtProjectConfig = connection) =>
        projectAdapterFromConfig(
            config,
            warehouseClientMock,
            { warehouseCatalog: undefined, onWarehouseCatalogChange: vi.fn() },
            SupportedDbtVersions.V1_10,
            [],
            null,
            {
                resolve: () =>
                    toDbtTarget(
                        {
                            type: WarehouseTypes.POSTGRES,
                            host: 'localhost',
                            port: 5432,
                            user: 'postgres',
                            password: 'test',
                            dbname: 'postgres',
                            schema: 'public',
                        },
                        { explicitCredentials: false },
                    ),
                policy: { explicitCredentials: false },
            },
        );
    const adapters: Awaited<ReturnType<typeof createAdapter>>[] = [];

    it('passes cancellation through the native repository test', async () => {
        const adapter = await createAdapter();
        adapters.push(adapter);
        const controller = new AbortController();
        const reason = new Error('leaf_a interrupted');
        const refresh = vi
            .spyOn(GitRepository.prototype, 'refresh')
            .mockImplementationOnce(async (signal) => {
                expect(signal).toBe(controller.signal);
                controller.abort(reason);
                signal!.throwIfAborted();
            });
        try {
            await expect(
                adapter.test({ signal: controller.signal }),
            ).rejects.toBe(reason);
            expect(refresh).toHaveBeenCalledOnce();
        } finally {
            refresh.mockRestore();
        }
    });

    beforeEach(() => {
        vi.clearAllMocks();
        const git = { clone, pull, env, cwd: vi.fn().mockReturnThis() };
        env.mockReturnValue(git);
        vi.mocked(simpleGit).mockReturnValue(
            git as unknown as ReturnType<typeof simpleGit>,
        );
        pull.mockRejectedValue(new Error('No checkout yet'));
        clone.mockImplementation(async (_url: string, directory: string) => {
            const modelDir = path.join(directory, 'analytics/models/nested');
            await fs.mkdir(modelDir, { recursive: true });
            await fs.writeFile(path.join(modelDir, 'sales.yaml'), modelYaml);
        });
        vi.mocked(getInstallationToken).mockResolvedValue('ghs_test');
    });
    afterEach(async () => {
        await Promise.all(
            adapters.splice(0).map((adapter) => adapter.destroy()),
        );
    });

    it('uses the installation, selected preview branch and subdirectory without dbt or catalog access', async () => {
        const catalog = vi.spyOn(warehouseClientMock, 'getCatalog');
        const adapter = await createAdapter();
        adapters.push(adapter);
        expect(adapter).toBeInstanceOf(NativeGitProjectAdapter);
        const explores = await adapter.compileAllExplores(undefined, true);
        expect(getInstallationToken).toHaveBeenCalledWith('123');
        expect(clone).toHaveBeenCalledWith(
            'https://github.com/org/native.git',
            expect.any(String),
            expect.objectContaining({ '--branch': 'preview/change' }),
        );
        expect(explores).toEqual([
            expect.objectContaining({
                tables: expect.objectContaining({
                    orders: expect.objectContaining({
                        ymlPath: 'models/nested/sales.yaml',
                    }),
                }),
            }),
        ]);
        expect(catalog).not.toHaveBeenCalled();
        expect(DbtCliClient).not.toHaveBeenCalled();
        expect(await fs.readdir(path.dirname(adapter.dbtProjectDir!))).toEqual([
            'analytics',
        ]);
        expect(env).toHaveBeenCalledWith(
            'GIT_CONFIG_GLOBAL',
            expect.stringContaining('git_credentials_'),
        );
        catalog.mockRestore();
    });

    it.each([
        'type: model\nname: broken\n',
        `${modelYaml}metrics:\n  broken:\n    type: sum\n    sql: \${missing}\n`,
    ])(
        'fails before exposing a refresh stream when any native file is invalid',
        async (invalidYaml) => {
            const adapter = await createAdapter();
            adapters.push(adapter);
            await adapter.compileAllExplores(undefined);
            pull.mockResolvedValue({});
            await fs.writeFile(
                path.join(adapter.dbtProjectDir!, 'models/broken.yml'),
                invalidYaml.replace('name: orders', 'name: broken'),
            );
            await expect(
                adapter.prepareExploreStream(undefined, false, true),
            ).rejects.toThrow(/broken/);
        },
    );

    it('refuses to hand over its models unless the caller allows Lightdash YAML', async () => {
        const adapter = await createAdapter();
        adapters.push(adapter);

        await expect(adapter.getDbtManifest()).rejects.toThrow(
            'Native YAML projects cannot be combined with additional dbt sources.',
        );
        expect(clone).not.toHaveBeenCalled();
    });

    it('leaves joins to models of other sources to the full compile when it compiles with other sources', async () => {
        clone.mockImplementation(async (_url: string, directory: string) => {
            const modelDir = path.join(directory, 'analytics/models');
            await fs.mkdir(modelDir, { recursive: true });
            await fs.writeFile(
                path.join(modelDir, 'orders.yml'),
                `${modelYaml}joins:\n  - join: customers\n    sql_on: \${orders.id} = \${customers.id}\n`,
            );
        });
        const adapter = await createAdapter();
        adapters.push(adapter);

        await expect(adapter.test()).rejects.toThrow(
            'cannot find table with name "customers"',
        );
        await expect(
            adapter.test({ compilesWithOtherSources: true }),
        ).resolves.toBeUndefined();
    });

    it('still fails the test for an invalid file when it compiles with other sources', async () => {
        clone.mockImplementation(async (_url: string, directory: string) => {
            const modelDir = path.join(directory, 'analytics/models');
            await fs.mkdir(modelDir, { recursive: true });
            await fs.writeFile(
                path.join(modelDir, 'orders.yml'),
                'type: model\nname: orders\n',
            );
        });
        const adapter = await createAdapter();
        adapters.push(adapter);

        await expect(
            adapter.test({ compilesWithOtherSources: true }),
        ).rejects.toThrow('Invalid Lightdash model');
    });

    it('hands over its models as Lightdash YAML model nodes without dbt or catalog access', async () => {
        const catalog = vi.spyOn(warehouseClientMock, 'getCatalog');
        const adapter = await createAdapter();
        adapters.push(adapter);

        const { manifest, selectedModelIds } = await adapter.getDbtManifest({
            allowLightdashYaml: true,
        });

        expect(selectedModelIds).toBeUndefined();
        expect(manifest.metadata).toMatchObject({
            adapter_type: warehouseClientMock.getAdapterType(),
            project_name: 'lightdash_yaml_org_native_analytics',
        });
        expect(manifest.nodes).toEqual({
            'model.lightdash_yaml_org_native_analytics.orders':
                expect.objectContaining({
                    name: 'orders',
                    package_name: 'lightdash_yaml_org_native_analytics',
                    lightdash_yaml_model: true,
                    original_file_path: 'models/nested/sales.yaml',
                    meta: expect.objectContaining({
                        sql_from: 'public.orders',
                    }),
                }),
        });
        expect(catalog).not.toHaveBeenCalled();
        expect(DbtCliClient).not.toHaveBeenCalled();
        catalog.mockRestore();
    });

    describe('in a folder that also holds a dbt project', () => {
        const writeDbtProject = async (projectDir: string) => {
            await fs.mkdir(path.join(projectDir, 'models'), {
                recursive: true,
            });
            await fs.writeFile(
                path.join(projectDir, 'dbt_project.yml'),
                'name: shop\nversion: 1.0\n',
            );
            await fs.writeFile(
                path.join(projectDir, 'models/orders.sql'),
                'select 1 as id',
            );
            await fs.writeFile(
                path.join(projectDir, 'models/schema.yml'),
                'version: 2\nmodels:\n  - name: orders\n',
            );
        };
        const oldMessage =
            'No native Lightdash models found. Add model YAML files under models/ or lightdash/models/ in the configured project subdirectory.';

        it('reads lightdash/models/ when it compiles with other sources and models/ only has dbt files', async () => {
            clone.mockImplementation(
                async (_url: string, directory: string) => {
                    const projectDir = path.join(directory, 'analytics');
                    await writeDbtProject(projectDir);
                    await fs.mkdir(path.join(projectDir, 'lightdash/models'), {
                        recursive: true,
                    });
                    await fs.writeFile(
                        path.join(projectDir, 'lightdash/models/orders.yml'),
                        modelYaml,
                    );
                },
            );
            const adapter = await createAdapter();
            adapters.push(adapter);

            const { manifest } = await adapter.getDbtManifest({
                allowLightdashYaml: true,
            });

            expect(Object.values(manifest.nodes)).toEqual([
                expect.objectContaining({
                    name: 'orders',
                    original_file_path: 'lightdash/models/orders.yml',
                }),
            ]);
            await expect(
                adapter.test({ compilesWithOtherSources: true }),
            ).resolves.toBeUndefined();
        });

        it('reads lightdash/models/ when a dbt schema in models/ has a duplicate key', async () => {
            clone.mockImplementation(
                async (_url: string, directory: string) => {
                    const projectDir = path.join(directory, 'analytics');
                    await writeDbtProject(projectDir);
                    await fs.writeFile(
                        path.join(projectDir, 'models/schema.yml'),
                        'version: 2\nmodels:\n  - name: orders\n    description: Old\n    description: New\n',
                    );
                    const modelDir = path.join(projectDir, 'lightdash/models');
                    await fs.mkdir(modelDir, { recursive: true });
                    await fs.writeFile(
                        path.join(modelDir, 'orders.yml'),
                        modelYaml,
                    );
                },
            );
            const adapter = await createAdapter();
            adapters.push(adapter);

            await expect(
                adapter.test({ compilesWithOtherSources: true }),
            ).resolves.toBeUndefined();
            const { manifest } = await adapter.getDbtManifest({
                allowLightdashYaml: true,
            });
            expect(Object.values(manifest.nodes)).toEqual([
                expect.objectContaining({
                    name: 'orders',
                    original_file_path: 'lightdash/models/orders.yml',
                }),
            ]);
            await expect(adapter.test()).rejects.toThrow(
                'duplicated mapping key',
            );
        });

        it.each(['sql_from: public.other_orders', 'type: chart'])(
            'rejects duplicate keys in Lightdash model files when compiling with other sources (%s)',
            async (duplicate) => {
                clone.mockImplementation(
                    async (_url: string, directory: string) => {
                        const modelDir = path.join(
                            directory,
                            'analytics/models',
                        );
                        await fs.mkdir(modelDir, { recursive: true });
                        await fs.writeFile(
                            path.join(modelDir, 'orders.yml'),
                            `${modelYaml}${duplicate}\n`,
                        );
                    },
                );
                const adapter = await createAdapter();
                adapters.push(adapter);

                await expect(
                    adapter.getDbtManifest({ allowLightdashYaml: true }),
                ).rejects.toThrow('duplicated mapping key');
            },
        );

        it('keeps the compile of a project with only this source unchanged', async () => {
            clone.mockImplementation(
                async (_url: string, directory: string) => {
                    const projectDir = path.join(directory, 'analytics');
                    await writeDbtProject(projectDir);
                    await fs.mkdir(path.join(projectDir, 'lightdash/models'), {
                        recursive: true,
                    });
                    await fs.writeFile(
                        path.join(projectDir, 'lightdash/models/orders.yml'),
                        modelYaml,
                    );
                },
            );
            const adapter = await createAdapter();
            adapters.push(adapter);

            await expect(adapter.compileAllExplores(undefined)).rejects.toThrow(
                oldMessage,
            );
            await expect(adapter.test()).rejects.toThrow(oldMessage);
        });

        it('names the folders it looked in when neither has a Lightdash model', async () => {
            clone.mockImplementation(
                async (_url: string, directory: string) => {
                    await writeDbtProject(path.join(directory, 'analytics'));
                },
            );
            const adapter = await createAdapter();
            adapters.push(adapter);

            const message =
                'No Lightdash models found. Looked in models/ and lightdash/models/ in the configured project subdirectory. models/ has no Lightdash model files, and lightdash/models/ does not exist. A Lightdash model file is a YAML file with "type: model".';
            await expect(
                adapter.getDbtManifest({ allowLightdashYaml: true }),
            ).rejects.toThrow(message);
            await expect(
                adapter.test({ compilesWithOtherSources: true }),
            ).rejects.toThrow(message);
        });
    });

    it('keeps the checkout when the compile still needs the project files', async () => {
        const adapter = await createAdapter();
        adapters.push(adapter);
        await adapter.getDbtManifest({ allowLightdashYaml: true });

        await adapter.releaseDisk({ keepProject: true });
        await expect(fs.stat(adapter.dbtProjectDir!)).resolves.toBeDefined();

        await adapter.releaseDisk();
        await expect(fs.stat(adapter.dbtProjectDir!)).rejects.toThrow();
    });

    it('keeps omitted format settings on the existing dbt adapter', async () => {
        const adapter = await createAdapter({
            ...connection,
            semanticLayer: undefined,
        });
        adapters.push(adapter);
        expect(adapter).toBeInstanceOf(DbtGithubProjectAdapter);
    });

    it('rejects a project subdirectory escaping the checkout before cloning', async () => {
        await expect(
            createAdapter({ ...connection, project_sub_path: '../outside' }),
        ).rejects.toThrow('within the Git repository');
        expect(clone).not.toHaveBeenCalled();
    });
    const bitbucketConnection = {
        type: DbtProjectType.BITBUCKET as const,
        semanticLayer: 'lightdash' as const,
        username: 'demo-user',
        personal_access_token: 'test-bitbucket-token',
        repository: 'org/native',
        branch: 'main',
        project_sub_path: 'analytics',
    };

    it('compiles and refreshes native Bitbucket files without dbt, preserving nested filenames', async () => {
        const adapter = await createAdapter(bitbucketConnection);
        adapters.push(adapter);
        const explores = await adapter.compileAllExplores(undefined);
        expect(adapter).toBeInstanceOf(NativeGitProjectAdapter);
        expect(clone).toHaveBeenCalledWith(
            'https://bitbucket.org/org/native.git',
            expect.any(String),
            expect.objectContaining({ '--branch': 'main' }),
        );
        expect(explores[0]?.tables?.orders.ymlPath).toBe(
            'models/nested/sales.yaml',
        );
        expect(DbtCliClient).not.toHaveBeenCalled();
        pull.mockResolvedValue({});
        await fs.writeFile(
            path.join(adapter.dbtProjectDir!, 'models/nested/sales.yaml'),
            modelYaml.replace('sql: id', 'sql: order_id'),
        );
        const refreshed = await adapter.compileAllExplores(undefined);
        expect(refreshed[0]?.tables?.orders.dimensions.id.sql).toBe('order_id');
    });

    it('rejects native Bitbucket Server before cloning', async () => {
        await expect(
            createAdapter({
                ...bitbucketConnection,
                host_domain: 'bitbucket.example.com',
            }),
        ).rejects.toThrow('Bitbucket Cloud');
        expect(clone).not.toHaveBeenCalled();
    });

    it('keeps existing Bitbucket connections on dbt', async () => {
        const adapter = await createAdapter({
            ...bitbucketConnection,
            semanticLayer: undefined,
        });
        adapters.push(adapter);
        expect(adapter).toBeInstanceOf(DbtBitBucketProjectAdapter);
    });

    it('rejects invalid native Bitbucket refreshes before exposing a stream', async () => {
        const adapter = await createAdapter(bitbucketConnection);
        adapters.push(adapter);
        await adapter.compileAllExplores(undefined);
        pull.mockResolvedValue({});
        await fs.writeFile(
            path.join(adapter.dbtProjectDir!, 'models/broken.yml'),
            'type: model\nname: broken\n',
        );
        await expect(
            adapter.prepareExploreStream(undefined, false, true),
        ).rejects.toThrow('broken');
    });
});
