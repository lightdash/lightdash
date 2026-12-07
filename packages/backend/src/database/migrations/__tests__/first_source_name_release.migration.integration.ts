import {
    convertExplores,
    DbtProjectType,
    DEFAULT_SPOTLIGHT_CONFIG,
    DefaultSupportedDbtVersion,
    DimensionType,
    isExploreError,
    ParameterError,
    ProjectType,
    SupportedDbtAdapter,
    type DbtModelNode,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { ProjectDbtSourcesModel } from '../../../models/ProjectDbtSourcesModel';
import {
    allocateStagedExploreNames,
    getExploreIdentities,
} from '../../../models/ProjectModel/exploreNameAllocation';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { compileGroupAvailability } from '../../../projectAdapters/CompileGroup';
import { listUnlistedProjectSources } from '../../../services/cliDeployedSource';
import { ProjectService } from '../../../services/ProjectService/ProjectService';
import { validExplore } from '../../../services/ProjectService/ProjectService.mock';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../testing/migratedDatabase';
import { EncryptionUtil } from '../../../utils/EncryptionUtil/EncryptionUtil';
import { warehouseClientMock } from '../../../utils/QueryBuilder/MetricQueryBuilder.mock';

vi.mock('../../../config/lightdashConfig', async () => {
    const { lightdashConfigMock: config } =
        await import('../../../config/lightdashConfig.mock');
    return { lightdashConfig: config };
});

let migrated: MigratedDatabase;
let database: Knex;
let projectModel: ProjectModel;
let projectDbtSourcesModel: ProjectDbtSourcesModel;
const encryptionUtil = new EncryptionUtil({
    lightdashConfig: lightdashConfigMock,
});
let organizationId: number;

beforeAll(async () => {
    migrated = await createMigratedDatabase();
    database = migrated.database;
    projectModel = new ProjectModel({
        database,
        lightdashConfig: lightdashConfigMock,
        encryptionUtil,
    });
    projectDbtSourcesModel = new ProjectDbtSourcesModel({
        database,
        encryptionUtil,
    });
    [{ organization_id: organizationId }] = await database('organizations')
        .insert({ organization_name: 'Source removal fixture' })
        .returning('organization_id');
});

afterAll(async () => migrated?.destroy());

const addSource = async (projectUuid: string, name: string) => {
    const [{ project_dbt_source_uuid: sourceUuid }] = await database(
        'project_dbt_sources',
    )
        .insert({
            project_uuid: projectUuid,
            name,
            is_primary: false,
            precedence: 1,
            dbt_connection_type: DbtProjectType.GITHUB,
            dbt_connection: null,
            warehouse_database: null,
            warehouse_schema: null,
        })
        .returning('project_dbt_source_uuid');
    return sourceUuid;
};

const setup = async (otherModel: string, saveNames = true) => {
    const [{ project_uuid: projectUuid, dbt_source_uuid: primaryUuid }] =
        await database('projects')
            .insert({
                name: 'Source removal fixture',
                organization_id: organizationId,
                project_type: ProjectType.DEFAULT,
                dbt_connection_type: DbtProjectType.GITHUB,
                dbt_connection: Buffer.from('fixture'),
                dbt_version: DefaultSupportedDbtVersion,
                copied_from_project_uuid: null,
                organization_warehouse_credentials_uuid: null,
                created_by_user_uuid: null,
            })
            .returning(['project_uuid', 'dbt_source_uuid']);
    const firstSourceUuid = primaryUuid ?? projectUuid;
    await database('projects')
        .where('project_uuid', projectUuid)
        .update({ dbt_source_name: 'original' });
    await ProjectDbtSourcesModel.upsertPrimarySource(database, projectUuid);
    const remainingSourceUuid = await addSource(projectUuid, 'remaining');
    if (saveNames)
        await database('explore_name_allocations').insert([
            {
                project_uuid: projectUuid,
                name: 'orders',
                source_key: 'primary',
                source_name: 'original',
                package_name: 'original',
                model_unique_id: 'model.original.orders',
                model_name: 'orders',
            },
            {
                project_uuid: projectUuid,
                name: `remaining__${otherModel}`,
                source_key: remainingSourceUuid,
                source_name: 'remaining',
                package_name: 'remaining',
                model_unique_id: `model.remaining.${otherModel}`,
                model_name: otherModel,
            },
        ]);
    const ordersName = () =>
        database('explore_name_allocations')
            .select('is_reserved')
            .where({ project_uuid: projectUuid, name: 'orders' })
            .first();
    const remove = (sourceUuid: string, kind: 'project' | 'additional') =>
        projectModel.runInDbtSourceWriteLock(projectUuid, (trx) =>
            projectModel.removeDbtSourceAndItsExplores(
                projectUuid,
                sourceUuid,
                kind,
                trx,
            ),
        );
    const addReplacement = async (refreshRemainingSource = false) => {
        const sourceUuid = await addSource(projectUuid, 'replacement');
        const identity = {
            sourceUuid,
            sourceName: 'replacement',
            packageName: 'replacement',
            uniqueId: 'model.replacement.orders',
            modelName: 'orders',
        };
        const explore = {
            ...validExplore,
            name: 'orders',
            baseTable: 'orders',
            joinedTables: [],
            tables: {
                orders: {
                    ...validExplore.tables.a,
                    name: 'orders',
                    dbtSourceUuid: sourceUuid,
                    dbtSourceName: identity.sourceName,
                    dbtPackageName: identity.packageName,
                    dbtModelUniqueId: identity.uniqueId,
                },
            },
            dbtModelIdentity: identity,
        };
        return database.transaction(async (trx) => {
            const saveUuid = randomUUID();
            await trx('cached_explore_staging').insert({
                project_uuid: projectUuid,
                save_uuid: saveUuid,
                name: explore.name,
                table_names: ['orders'],
                explore,
            });
            return allocateStagedExploreNames(trx, projectUuid, saveUuid, {
                mode: 'refresh',
                compileSourcesIndividually: true,
                models: [identity],
                refreshedSourceUuids: refreshRemainingSource
                    ? [sourceUuid, remainingSourceUuid]
                    : [sourceUuid],
                warnings: [],
            });
        });
    };
    return {
        projectUuid,
        firstSourceUuid,
        remainingSourceUuid,
        ordersName,
        firstSourceNameReserved: () =>
            projectModel.hasPrimaryExploreNameAllocations(projectUuid),
        remove,
        addReplacement,
    };
};

test.each(['remaining', 'old_source_name'])(
    'removes only the first source’s legacy explores when the other explore identifies %s',
    async (savedSourceName) => {
        const { projectUuid, firstSourceUuid, remainingSourceUuid, remove } =
            await setup('customers', false);
        await addSource(projectUuid, 'finance');
        const cached = (
            name: string,
            sourceName: string,
            packageName: string,
        ) => ({
            ...validExplore,
            name,
            baseTable: name,
            joinedTables: [],
            tables: {
                [name]: {
                    ...validExplore.tables.a,
                    name,
                    dbtSourceName: sourceName,
                    dbtPackageName: packageName,
                },
            },
        });
        await projectModel.saveExploresToCache(projectUuid, [
            cached('orders', 'original', 'core_models'),
            cached('customers', savedSourceName, 'shared_models'),
            cached('payments', 'finance', 'shared_models'),
        ]);
        const saved = () =>
            database('cached_explore')
                .where('project_uuid', projectUuid)
                .orderBy('name')
                .pluck('name');
        const removeFirst = () => remove(firstSourceUuid, 'project');

        if (savedSourceName === 'remaining') {
            await removeFirst();
            expect(await saved()).toEqual(['customers', 'payments']);
            expect(await projectModel.getDbtConnectionType(projectUuid)).toBe(
                DbtProjectType.NONE,
            );
        } else {
            await expect(removeFirst()).rejects.toThrow('Refresh the project');
            expect(await saved()).toEqual(['customers', 'orders', 'payments']);
            expect(await projectModel.getDbtConnectionType(projectUuid)).toBe(
                DbtProjectType.GITHUB,
            );
        }
        expect(
            await database('project_dbt_sources')
                .where('project_dbt_source_uuid', remainingSourceUuid)
                .first(),
        ).toBeDefined();
    },
);

test('frees the first source’s plain name when no other source has that model', async () => {
    const {
        firstSourceUuid,
        ordersName,
        firstSourceNameReserved,
        remove,
        addReplacement,
    } = await setup('customers');

    await remove(firstSourceUuid, 'project');

    expect(await ordersName()).toBeUndefined();
    expect(await firstSourceNameReserved()).toBe(false);
    expect((await addReplacement()).names).toEqual(['orders']);
});

test('joins the replacement source on the first refresh after removing the first source', async () => {
    const { projectUuid, firstSourceUuid, remainingSourceUuid, remove } =
        await setup('invoices');
    await remove(firstSourceUuid, 'project');
    const replacementUuid = await addSource(projectUuid, 'replacement');
    const identity = await projectModel.getDbtSourceIdentity(projectUuid);
    const sources =
        await projectDbtSourcesModel.getAllSourcesWithBindings(projectUuid);
    const unlisted = await listUnlistedProjectSources(
        sources,
        identity,
        (uuid) =>
            projectModel.countCachedExploresForDbtSource(projectUuid, uuid),
    );
    const node = (
        name: string,
        sourceName: string,
        sourceUuid: string,
    ): DbtModelNode => ({
        checksum: { name: '', checksum: '' },
        fqn: [],
        language: 'sql',
        raw_code: '',
        compiled: true,
        description: '',
        resource_type: 'model',
        database: 'analytics',
        schema: 'public',
        tags: [],
        depends_on: { nodes: [] },
        patch_path: null,
        name,
        alias: name,
        unique_id: `model.${sourceName}.${name}`,
        package_name: sourceName,
        path: `${name}.sql`,
        original_file_path: `models/${name}.sql`,
        lightdash_source_name: sourceName,
        lightdash_source_uuid: sourceUuid,
        relation_name: name,
        columns: {
            id: { name: 'id', data_type: DimensionType.NUMBER, meta: {} },
        },
        meta: {},
    });
    const invoices = node('invoices', 'remaining', remainingSourceUuid);
    invoices.meta = {
        joins: [{ join: 'orders', sql_on: '${invoices.id} = ${orders.id}' }],
    };
    const models = [invoices, node('orders', 'replacement', replacementUuid)];
    const explores = await convertExplores(
        models,
        false,
        SupportedDbtAdapter.POSTGRES,
        warehouseClientMock,
        { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
        {
            allowPartialCompilation: true,
            deferExploreNaming: true,
            modelInventory: models,
            joinAvailability: compileGroupAvailability(sources, [], unlisted),
            plainExploreNameOwners:
                await projectModel.getPlainExploreNameOwners(
                    projectUuid,
                    firstSourceUuid,
                    [...sources, ...unlisted],
                ),
            prefixedExploreNames: await projectModel.getPrefixedExploreNames(
                projectUuid,
                firstSourceUuid,
                sources,
            ),
        },
    );
    async function* boundExplores() {
        for (const explore of explores)
            yield { explore, warehouseConnectionUuid: null };
    }
    await projectModel.saveMultiConnectionExplores(
        projectUuid,
        boundExplores(),
        { kind: 'dbtSources', dbtSourceUuids: [firstSourceUuid] },
        undefined,
        {
            mode: 'refresh',
            compileSourcesIndividually: true,
            models: getExploreIdentities(models),
            refreshedSourceUuids: [remainingSourceUuid, replacementUuid],
            warnings: [],
        },
    );
    const explore = await projectModel.getExploreFromCache(
        projectUuid,
        'remaining__invoices',
    );
    const orders = await projectModel.getExploreFromCache(
        projectUuid,
        'orders',
    );

    expect(orders.dbtModelIdentity?.sourceUuid).toBe(replacementUuid);
    if (isExploreError(explore)) throw new Error('Invoices did not compile');
    expect(explore.warnings ?? []).toEqual([]);
    expect(explore.joinedTables).toHaveLength(1);
    expect(explore.tables[explore.joinedTables[0].table].dbtSourceUuid).toBe(
        replacementUuid,
    );
});

test.each([
    ['a new removal without explore reservations', 'invoices', true],
    ['an older removal with an explore reservation', 'orders', true],
    ['a CLI project with an added source', 'invoices', false],
] as const)(
    'checks the flag-off refresh for %s',
    async (scenario, otherModel, removed) => {
        const { projectUuid, firstSourceUuid, remainingSourceUuid, remove } =
            await setup(otherModel, removed);
        const cliConnection = encryptionUtil.encrypt(
            JSON.stringify({ type: DbtProjectType.NONE }),
        );
        await database('project_dbt_sources')
            .where('project_dbt_source_uuid', remainingSourceUuid)
            .update({
                dbt_connection: encryptionUtil.encrypt(
                    JSON.stringify({
                        type: DbtProjectType.GITHUB,
                        repository: 'fixture/analytics',
                        branch: 'main',
                        project_sub_path: '/',
                        authorization_method: 'personal_access_token',
                        personal_access_token: 'fixture',
                    }),
                ),
            });

        if (removed) await remove(firstSourceUuid, 'project');
        if (
            !removed ||
            scenario === 'an older removal with an explore reservation'
        ) {
            await database('projects')
                .where('project_uuid', projectUuid)
                .update({
                    dbt_connection_type: DbtProjectType.NONE,
                    dbt_connection: cliConnection,
                });
            await projectDbtSourcesModel.syncPrimarySource(projectUuid);
        }

        const service = new ProjectService({
            lightdashConfig: lightdashConfigMock,
            projectModel,
            projectDbtSourcesModel,
        } as never);
        const refreshGuard = service as unknown as {
            assertProjectCompilesWithFlagOff: (
                uuid: string,
                connectionType: DbtProjectType,
            ) => Promise<void>;
        };
        const assertSupported = refreshGuard.assertProjectCompilesWithFlagOff(
            projectUuid,
            DbtProjectType.NONE,
        );
        if (removed) {
            await expect(assertSupported).rejects.toThrow(
                new ParameterError(
                    'The first source was removed from this project. This workspace cannot refresh this project. Contact Lightdash support.',
                ),
            );
        } else {
            await expect(assertSupported).resolves.toBeUndefined();
        }
    },
);

test.each(['source removal', 'refresh'])(
    'releases a reserved name when the competing model disappears through %s',
    async (operation) => {
        const {
            firstSourceUuid,
            remainingSourceUuid,
            ordersName,
            firstSourceNameReserved,
            remove,
            addReplacement,
        } = await setup('orders');

        await remove(firstSourceUuid, 'project');

        expect(await ordersName()).toEqual({ is_reserved: true });
        expect(await firstSourceNameReserved()).toBe(true);

        if (operation === 'source removal') {
            await remove(remainingSourceUuid, 'additional');
            expect(await ordersName()).toBeUndefined();
        }

        expect((await addReplacement(operation === 'refresh')).names).toEqual([
            'orders',
        ]);
        expect(await firstSourceNameReserved()).toBe(false);
    },
);
