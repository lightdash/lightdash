import {
    convertExplores,
    DEFAULT_SPOTLIGHT_CONFIG,
    DimensionType,
    isExploreError,
    ProjectType,
    SupportedDbtAdapter,
    SupportedDbtVersions,
    type DbtModelNode,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import {
    ProjectModel,
    type BoundExplore,
} from '../../../models/ProjectModel/ProjectModel';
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

type Route =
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
        model('orders', 'shared_pkg', source, { label: 'Shared orders' }),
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

const compileAndSave = async (
    route: Route,
    shape: Shape,
    { thenFailExtraSource }: { thenFailExtraSource: boolean } = {
        thenFailExtraSource: false,
    },
) => {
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
        const [extraSource] =
            route === 'extraSource'
                ? await database('project_dbt_sources')
                      .insert({
                          project_uuid: projectUuid,
                          name: 'secondary',
                          is_primary: false,
                          precedence: 1,
                          dbt_connection_type: null,
                          dbt_connection: null,
                          warehouse_database: null,
                          warehouse_schema: null,
                      })
                      .returning('project_dbt_source_uuid')
                : [];
        if (route === 'existingAllocations')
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
        let source: Source = { uuid: primaryUuid, name: 'analytics' };
        if (route === 'existingAllocations' || route === 'noNaming')
            source = null;
        if (extraSource)
            source = {
                uuid: extraSource.project_dbt_source_uuid,
                name: 'secondary',
            };
        const models = shapes[shape](source);
        const naming = route !== 'noNaming';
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
                    refreshedSourceUuids: [
                        primaryUuid,
                        ...(source ? [source.uuid] : []),
                    ],
                    models:
                        route === 'existingAllocations'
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
        // A refresh where the extra source fails to compile keeps that source's published explores.
        if (thenFailExtraSource && extraSource)
            await projectModel.saveMultiConnectionExplores(
                projectUuid,
                (async function* noExplores(): AsyncGenerator<BoundExplore> {
                    yield* [];
                })(),
                {
                    kind: 'connections',
                    warehouseConnectionUuids: [],
                    dbtSourceUuids: [extraSource.project_dbt_source_uuid],
                },
                undefined,
                {
                    mode: 'refresh',
                    warnings: [],
                    refreshedSourceUuids: [primaryUuid],
                    models: [],
                },
            );
        const published = await database('cached_explore')
            .where('project_uuid', projectUuid)
            .select('name', 'explore');
        return Object.fromEntries(
            published.map(({ name, explore }) => [
                name,
                isExploreError(explore)
                    ? explore.errors[0].message
                    : explore.label,
            ]),
        );
    } finally {
        await database('projects').where('project_uuid', projectUuid).delete();
    }
};

const collisionsOf = (published: Record<string, string>) =>
    Object.entries(published)
        .filter(([name]) => name.endsWith('__conflict'))
        .map(([, message]) => message);

test.each<{ route: Route; shape: Shape; collidingName: string }>([
    {
        route: 'noSourcesNoAllocations',
        shape: 'additionalExploreNamedLikeItsOwnModel',
        collidingName: 'orders',
    },
    {
        route: 'existingAllocations',
        shape: 'additionalExploreNamedLikeItsOwnModel',
        collidingName: 'orders',
    },
    {
        route: 'extraSource',
        shape: 'additionalExploreNamedLikeItsOwnModel',
        collidingName: 'orders',
    },
    {
        route: 'noSourcesNoAllocations',
        shape: 'additionalExploreNamedLikeALaterModel',
        collidingName: 'customers',
    },
    {
        route: 'noSourcesNoAllocations',
        shape: 'additionalExploreRedefinedAfterTheModel',
        collidingName: 'customers',
    },
])(
    '$route / $shape keeps the explore a single-source project publishes',
    async ({ route, shape, collidingName }) => {
        const singleSource = await compileAndSave('noNaming', shape);
        const published = await compileAndSave(route, shape);
        expect(published[collidingName]).toBe(singleSource[collidingName]);
        expect(collisionsOf(published)).toEqual([
            expect.stringContaining(`"${collidingName}"`),
        ]);
    },
);

test('the same model name in two packages keeps the last and names both models', async () => {
    const published = await compileAndSave(
        'noSourcesNoAllocations',
        'sameModelNameInTwoPackages',
    );
    expect(Object.keys(published).sort()).toEqual([
        'analytics__orders__conflict',
        'orders',
    ]);
    expect(published.orders).toBe('Shared orders');
    const [message] = collisionsOf(published);
    expect(message).toContain('"orders"');
    expect(message).toContain('model.jaffle.orders');
    expect(message).toContain('model.shared_pkg.orders');
});

test('the collision error survives a refresh where its dbt source fails to compile', async () => {
    const published = await compileAndSave(
        'extraSource',
        'additionalExploreNamedLikeItsOwnModel',
        { thenFailExtraSource: true },
    );
    expect(collisionsOf(published)).toHaveLength(1);
});
