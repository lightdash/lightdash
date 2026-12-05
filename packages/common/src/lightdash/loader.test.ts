import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { compileLightdashModels } from '../compiler/compileLightdashModels';
import { warehouseClientMock } from '../compiler/exploreCompiler.mock';
import { isExploreError } from '../types/explore';
import { DEFAULT_SPOTLIGHT_CONFIG } from '../types/lightdashProjectConfig';
import { findLightdashModelFiles, loadLightdashModels } from './loader';

const modelYaml = `type: model
name: orders
order_fields_by: label
sql_from: public.orders
dimensions:
  - name: id
    type: number
    sql: id
`;

describe('native model loading and compilation', () => {
    let projectDir: string;
    beforeEach(async () => {
        projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'native-models-'));
    });
    afterEach(async () => {
        await fs.rm(projectDir, { recursive: true, force: true });
    });
    const writeModel = async (sourcePath: string, contents = modelYaml) => {
        const filePath = path.join(projectDir, sourcePath);
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, contents);
    };

    it.each(['models/nested/sales.yaml', 'lightdash/models/nested/sales.yml'])(
        'preserves the actual source path %s through explore compilation',
        async (sourcePath) => {
            await writeModel(sourcePath);
            const models = await loadLightdashModels(projectDir);
            const explores = await compileLightdashModels({
                models,
                warehouseSqlBuilder: warehouseClientMock,
                lightdashProjectConfig: { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
                loadSources: true,
            });
            expect(explores).toHaveLength(1);
            const explore = explores[0];
            if (!explore || isExploreError(explore))
                throw new Error('Expected compiled explore');
            expect(explore.tables.orders.ymlPath).toBe(sourcePath);
            expect(explore.tables.orders.orderFieldsBy).toBe('LABEL');
            expect(explore.tables.orders.dimensions.id).toBeDefined();
        },
    );

    it('prefers models/ over the legacy directory and ignores content YAML', async () => {
        await writeModel('models/orders.yml');
        await writeModel('models/space.yml', 'type: space\nname: My space\n');
        await writeModel('lightdash/models/ignored.yml');
        expect(
            (await loadLightdashModels(projectDir)).map(
                (model) => model.sourcePath,
            ),
        ).toEqual(['models/orders.yml']);
    });

    describe('next to a dbt project', () => {
        const writeDbtProject = async () => {
            await writeModel('dbt_project.yml', 'name: shop\nversion: 1.0\n');
            await writeModel('models/orders.sql', 'select 1 as id');
            await writeModel(
                'models/schema.yml',
                'version: 2\nmodels:\n  - name: orders\n',
            );
        };

        it('keeps using only models/ when no option is given', async () => {
            await writeDbtProject();
            await writeModel('lightdash/models/orders.yml');
            await expect(loadLightdashModels(projectDir)).resolves.toEqual([]);
            await expect(findLightdashModelFiles(projectDir)).resolves.toEqual(
                [],
            );
        });

        it('reads lightdash/models/ when models/ has no Lightdash model files and the caller asks for it', async () => {
            await writeDbtProject();
            await writeModel('lightdash/models/orders.yml');
            expect(
                (
                    await loadLightdashModels(
                        projectDir,
                        {},
                        {
                            skipDirectoriesWithoutModels: true,
                        },
                    )
                ).map((model) => model.sourcePath),
            ).toEqual(['lightdash/models/orders.yml']);
        });

        it('uses only models/ when both folders have Lightdash model files', async () => {
            await writeModel('models/orders.yml');
            await writeModel(
                'lightdash/models/customers.yml',
                modelYaml.replace('name: orders', 'name: customers'),
            );
            expect(
                (
                    await loadLightdashModels(
                        projectDir,
                        {},
                        {
                            skipDirectoriesWithoutModels: true,
                        },
                    )
                ).map((model) => model.sourcePath),
            ).toEqual(['models/orders.yml']);
        });

        it('finds nothing when neither folder has Lightdash model files', async () => {
            await writeDbtProject();
            await writeModel('lightdash/models/space.yml', 'type: space\n');
            await expect(
                loadLightdashModels(
                    projectDir,
                    {},
                    {
                        skipDirectoriesWithoutModels: true,
                    },
                ),
            ).resolves.toEqual([]);
        });
    });

    it.each(['type: model\nname: broken\n', 'type: model\ndimensions: ['])(
        'rejects invalid YAML instead of deploying only the remaining models',
        async (contents) => {
            await writeModel('models/orders.yml');
            await writeModel('models/broken.yml', contents);
            await expect(loadLightdashModels(projectDir)).rejects.toThrow(
                /broken.yml/,
            );
        },
    );

    it('rejects duplicate model names and identifies both source files', async () => {
        await writeModel('models/a.yml');
        await writeModel('models/nested/b.yml');
        await expect(loadLightdashModels(projectDir)).rejects.toThrow(
            'Duplicate Lightdash model "orders" in models/a.yml and models/nested/b.yml',
        );
    });
    it('rejects a models directory symlink that leaves the project', async () => {
        const nestedProject = path.join(projectDir, 'nested-project');
        await writeModel('outside/orders.yml');
        await fs.mkdir(nestedProject);
        await fs.symlink(
            path.join(projectDir, 'outside'),
            path.join(nestedProject, 'models'),
        );
        await expect(loadLightdashModels(nestedProject)).rejects.toThrow(
            'within the project directory',
        );
    });

    describe('live_source', () => {
        const liveModelYaml = `type: model
name: google_analytics_report
live_source: google_analytics
sql_from: report
dimensions:
  - name: date
    type: date
    sql: \${TABLE}.date
`;
        const liveSources = { google_analytics: ['report'] };

        it('binds a model to the live source it names', async () => {
            await writeModel('models/orders.yml');
            await writeModel('models/ga/report.yml', liveModelYaml);
            const models = await loadLightdashModels(projectDir, liveSources);
            expect(
                models.map(({ name, live_source: liveSource }) => ({
                    name,
                    liveSource,
                })),
            ).toEqual([
                {
                    name: 'google_analytics_report',
                    liveSource: 'google_analytics',
                },
                { name: 'orders', liveSource: undefined },
            ]);
        });

        it('never compiles a live source model against the warehouse', async () => {
            await writeModel('models/orders.yml');
            await writeModel('models/ga/report.yml', liveModelYaml);
            await expect(
                compileLightdashModels({
                    models: await loadLightdashModels(projectDir, liveSources),
                    warehouseSqlBuilder: warehouseClientMock,
                    lightdashProjectConfig: {
                        spotlight: DEFAULT_SPOTLIGHT_CONFIG,
                    },
                }),
            ).rejects.toThrow(
                'reads live source "google_analytics", not the warehouse',
            );
        });

        it('rejects a live source the project lacks', async () => {
            await writeModel('models/ga/report.yml', liveModelYaml);
            await expect(loadLightdashModels(projectDir)).rejects.toThrow(
                /report\.yml: live source "google_analytics" doesn't exist in this project/,
            );
        });

        it('rejects a table the live source lacks', async () => {
            await writeModel('models/ga/report.yml', liveModelYaml);
            await expect(
                loadLightdashModels(projectDir, {
                    google_analytics: ['events'],
                }),
            ).rejects.toThrow(
                /live source "google_analytics" has no table "report"/,
            );
        });

        it('rejects an empty live source name', async () => {
            await writeModel(
                'models/ga/report.yml',
                liveModelYaml.replace(
                    'live_source: google_analytics',
                    "live_source: ''",
                ),
            );
            await expect(
                loadLightdashModels(projectDir, liveSources),
            ).rejects.toThrow(/live_source/);
        });
    });
});
