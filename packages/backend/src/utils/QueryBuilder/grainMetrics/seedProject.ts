import { type DuckDBConnection } from '@duckdb/node-api';
import {
    convertExplores,
    DEFAULT_SPOTLIGHT_CONFIG,
    isExploreError,
    SupportedDbtAdapter,
    type DbtModelNode,
    type Explore,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import * as fs from 'fs';
import * as yaml from 'js-yaml';
import * as path from 'path';

// Loads the demo project's semi-additive and level of detail examples. Tests
// read the same YAML and seed files as the seeded development environment.
const DBT_ROOT = path.resolve(
    __dirname,
    '../../../../../../examples/full-jaffle-shop-demo/dbt',
);
const MODELS_DIR = path.join(DBT_ROOT, 'models/semantic_layer_examples');
const SEEDS_DIR = path.join(DBT_ROOT, 'data/semantic_layer_examples');

type YamlModel = {
    name: string;
    description?: string;
    meta?: DbtModelNode['meta'];
    columns?: Array<{ name: string; meta?: Record<string, unknown> }>;
};

const parseModels = (yamlText: string): YamlModel[] =>
    (yaml.load(yamlText) as { models: YamlModel[] }).models;

const toModelNodes = (models: YamlModel[]): DbtModelNode[] =>
    models.map((model) => ({
        alias: model.name,
        checksum: { name: '', checksum: '' },
        fqn: ['jaffle_shop', 'semantic_layer_examples', model.name],
        language: 'sql',
        package_name: 'jaffle_shop',
        path: `semantic_layer_examples/${model.name}.sql`,
        raw_code: '',
        compiled: true,
        unique_id: `model.jaffle_shop.${model.name}`,
        description: model.description ?? '',
        resource_type: 'model',
        columns: Object.fromEntries(
            (model.columns ?? []).map((column) => [
                column.name,
                { name: column.name, meta: column.meta ?? {} },
            ]),
        ),
        meta: model.meta ?? {},
        config: { materialized: 'table' },
        database: 'memory',
        schema: 'main',
        name: model.name,
        tags: [],
        relation_name: `"${model.name}"`,
        depends_on: { nodes: [] },
        patch_path: null,
        original_file_path: `models/semantic_layer_examples/${model.name}.sql`,
    })) as unknown as DbtModelNode[];

const loadModels = (): DbtModelNode[] =>
    toModelNodes(
        fs
            .readdirSync(MODELS_DIR)
            .filter((file) => file.endsWith('.yml'))
            .flatMap((file) =>
                parseModels(
                    fs.readFileSync(path.join(MODELS_DIR, file), 'utf8'),
                ),
            ),
    );

const compileExplores = async (
    models: DbtModelNode[],
): Promise<Record<string, Explore>> => {
    const explores = await convertExplores(
        models,
        false,
        SupportedDbtAdapter.DUCKDB,
        warehouseSqlBuilderFromType(SupportedDbtAdapter.DUCKDB),
        { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
    );
    return Object.fromEntries(
        explores.map((explore) => {
            if (isExploreError(explore)) {
                throw new Error(
                    `${explore.name}: ${explore.errors
                        .map((error) => error.message)
                        .join('; ')}`,
                );
            }
            return [explore.name, explore];
        }),
    );
};

// Each model selects everything from its `<model>_raw` seed.
export const loadSeedData = async (
    db: DuckDBConnection,
    options: { exclude?: Record<string, string> } = {},
) => {
    const seeds = fs
        .readdirSync(SEEDS_DIR)
        .filter((file) => file.endsWith('_raw.csv'));
    await seeds.reduce(async (previous, file) => {
        await previous;
        const model = file.replace(/_raw\.csv$/, '');
        const where = options.exclude?.[model];
        await db.run(
            `CREATE OR REPLACE TABLE "${model}" AS SELECT * FROM read_csv_auto('${path.join(
                SEEDS_DIR,
                file,
            )}')${where ? ` WHERE NOT (${where})` : ''}`,
        );
    }, Promise.resolve());
};

export const loadSeedExplores = (): Promise<Record<string, Explore>> =>
    compileExplores(loadModels());

// Explores from model YAML written inline in a test.
export const exploresFromYaml = (
    yamlText: string,
): Promise<Record<string, Explore>> =>
    compileExplores(toModelNodes(parseModels(yamlText)));
