import {
    convertExplores,
    DEFAULT_SPOTLIGHT_CONFIG,
    DimensionType,
    ProjectType,
    SupportedDbtAdapter,
    SupportedDbtVersions,
    type DbtModelNode,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../testing/migratedDatabase';
import { EncryptionUtil } from '../../../utils/EncryptionUtil/EncryptionUtil';
import { warehouseClientMock } from '../../../utils/QueryBuilder/MetricQueryBuilder.mock';

let migrated: MigratedDatabase;
let database: Knex;
let projectModel: ProjectModel;
beforeAll(async () => {
    migrated = await createMigratedDatabase();
    database = migrated.database;
    projectModel = new ProjectModel({
        database,
        lightdashConfig: lightdashConfigMock,
        encryptionUtil: new EncryptionUtil({
            lightdashConfig: lightdashConfigMock,
        }),
    });
    await database('organizations').insert({
        organization_name: 'Staged explore name fixture',
    });
});
afterAll(async () => migrated?.destroy());

type Path =
    | 'noNaming'
    | 'noSourcesNoAllocations'
    | 'existingAllocations'
    | 'extraSource';
type Source = { uuid: string; name: string } | null;

const model = (
    name: string,
    packageName: string,
    source: Source,
    meta: DbtModelNode['meta'] = {},
): DbtModelNode => ({
    checksum: { name: '', checksum: '' },
    fqn: [],
    language: 'sql',
    raw_code: '',
    compiled: true,
    description: '',
    resource_type: 'model',
    database: 'analytics',
    schema: packageName,
    tags: [],
    depends_on: { nodes: [] },
    patch_path: null,
    name,
    alias: name,
    unique_id: `model.${packageName}.${name}`,
    package_name: packageName,
    path: `${name}.sql`,
    original_file_path: `models/${name}.sql`,
    ...(source
        ? {
              lightdash_source_name: source.name,
              lightdash_source_uuid: source.uuid,
          }
        : {}),
    relation_name: `${packageName}.${name}`,
    columns: {
        id: { name: 'id', data_type: DimensionType.NUMBER, meta: {} },
    },
    meta,
});

const viaOrders = {
    explores: { customers: { label: 'Customers via orders' } },
};
const shapes = {
    sameModelNameInTwoPackages: (source: Source) => [
        model('orders', 'jaffle', source),
        model('orders', 'shared_pkg', source),
    ],
    additionalExploreNamedLikeItsOwnModel: (source: Source) => [
        model('orders', 'jaffle', source, {
            explores: { orders: { label: 'Orders again' } },
        }),
        model('customers', 'jaffle', source),
    ],
    additionalExploreNamedLikeALaterModel: (source: Source) => [
        model('orders', 'jaffle', source, viaOrders),
        model('customers', 'jaffle', source),
    ],
    // The second "customers" additional explore overwrites the first staged row, so row order is not compile order.
    additionalExploreRedefinedAfterTheModel: (source: Source) => [
        model('orders', 'jaffle', source, viaOrders),
        model('customers', 'jaffle', source),
        model('payments', 'jaffle', source, {
            explores: { customers: { label: 'Customers via payments' } },
        }),
    ],
};
type Shape = keyof typeof shapes;

const compileAndSave = async (path: Path, shape: Shape) => {
    const organization = await database('organizations').first();
    if (!organization) throw new Error('Missing fixture organization');
    const [project] = await database('projects')
        .insert({
            name: 'Staged explore name fixture',
            organization_id: organization.organization_id,
            project_type: ProjectType.DEFAULT,
            dbt_connection_type: null,
            dbt_connection: null,
            dbt_version: SupportedDbtVersions.V1_12,
            organization_warehouse_credentials_uuid: null,
            copied_from_project_uuid: null,
            created_by_user_uuid: null,
        })
        .returning(['project_uuid', 'dbt_source_uuid']);
    const projectUuid = project.project_uuid;
    const primaryUuid = project.dbt_source_uuid ?? projectUuid;
    await database('projects')
        .where('project_uuid', projectUuid)
        .update({ dbt_source_name: 'analytics' });
    try {
        if (path === 'extraSource')
            await database('project_dbt_sources').insert({
                project_uuid: projectUuid,
                name: 'secondary',
                is_primary: false,
                precedence: 1,
                dbt_connection_type: null,
                dbt_connection: null,
                warehouse_database: null,
                warehouse_schema: null,
            });
        if (path === 'existingAllocations')
            await database('explore_name_allocations').insert({
                project_uuid: projectUuid,
                name: 'retired_model',
                source_key: 'primary',
                source_name: 'analytics',
                package_name: 'jaffle',
                model_unique_id: 'model.jaffle.retired_model',
                model_name: 'retired_model',
                is_reserved: false,
            });
        // A compile of a project with only allocation rows runs the primary adapter alone, so models carry no source stamp.
        const source =
            path === 'existingAllocations' || path === 'noNaming'
                ? null
                : { uuid: primaryUuid, name: 'analytics' };
        const models = shapes[shape](source);
        const naming = path !== 'noNaming';
        const compiled = await convertExplores(
            structuredClone(models),
            false,
            SupportedDbtAdapter.POSTGRES,
            warehouseClientMock,
            { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
            { deferExploreNaming: naming, allowPartialCompilation: true },
        );
        if (naming)
            await projectModel.saveMultiConnectionExplores(
                projectUuid,
                (async function* compiledExplores() {
                    for (const explore of compiled)
                        yield { explore, warehouseConnectionUuid: null };
                })(),
                { kind: 'connections', warehouseConnectionUuids: [] },
                undefined,
                {
                    mode: 'refresh',
                    warnings: [],
                    refreshedSourceUuids: [primaryUuid],
                    models:
                        path === 'existingAllocations'
                            ? []
                            : models.map((node) => ({
                                  sourceUuid:
                                      node.lightdash_source_uuid ?? null,
                                  sourceName:
                                      node.lightdash_source_name ?? null,
                                  packageName: node.package_name,
                                  uniqueId: node.unique_id,
                                  modelName: node.name,
                              })),
                },
            );
        else
            await projectModel.saveExploreStreamToCache(
                projectUuid,
                (async function* compiledExplores() {
                    yield* compiled;
                })(),
            );
        const published = await database('cached_explore')
            .where('project_uuid', projectUuid)
            .select('name', 'explore');
        return Object.fromEntries(
            published.map(({ name, explore }) => [
                name,
                explore.errors ? explore.errors[0].message : explore.label,
            ]),
        );
    } finally {
        await database('projects').where('project_uuid', projectUuid).delete();
    }
};

const collisionOf = (published: Record<string, string>) =>
    Object.entries(published).filter(([name]) => name.endsWith('__conflict'));

test.each<{ path: Path; shape: Shape; name: string }>([
    {
        path: 'noSourcesNoAllocations',
        shape: 'additionalExploreNamedLikeItsOwnModel',
        name: 'orders',
    },
    {
        path: 'existingAllocations',
        shape: 'additionalExploreNamedLikeItsOwnModel',
        name: 'orders',
    },
    {
        path: 'extraSource',
        shape: 'additionalExploreNamedLikeItsOwnModel',
        name: 'orders',
    },
    {
        path: 'noSourcesNoAllocations',
        shape: 'additionalExploreNamedLikeALaterModel',
        name: 'customers',
    },
    {
        path: 'noSourcesNoAllocations',
        shape: 'additionalExploreRedefinedAfterTheModel',
        name: 'customers',
    },
])(
    '$path / $shape keeps the explore a single-source project publishes',
    async ({ path, shape, name }) => {
        const singleSource = await compileAndSave('noNaming', shape);
        const published = await compileAndSave(path, shape);
        expect(published[name]).toBe(singleSource[name]);
        expect(collisionOf(published)).toHaveLength(1);
        expect(collisionOf(published)[0][1]).toContain(
            `also produces an explore named "${name}"`,
        );
    },
);

test('the same model name in two packages keeps the last and names both models', async () => {
    const published = await compileAndSave(
        'noSourcesNoAllocations',
        'sameModelNameInTwoPackages',
    );
    expect(published).toEqual({
        orders: 'Orders',
        analytics__orders__conflict:
            'Explore "orders" from model.jaffle.orders was not saved because model.shared_pkg.orders also produces an explore named "orders". Rename the model or the additional explore and refresh the project.',
    });
});
