import {
    InlineErrorType,
    isExploreError,
    SupportedDbtAdapter,
    type DbtExploreIdentity,
    type Explore,
} from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, RawQuery, Tracker } from 'knex-mock-client';
import { allocateStagedExploreNames } from './exploreNameAllocation';

const projectUuid = 'project-uuid';
const primaryUuid = 'primary-source';
const yamlUuid = 'yaml-source';
const saveUuid = 'save-uuid';

const identity = (
    sourceUuid: string,
    sourceName: string,
    packageName: string,
): DbtExploreIdentity => ({
    sourceUuid,
    sourceName,
    packageName,
    uniqueId: `model.${packageName}.customers`,
    modelName: 'customers',
});

const primaryCustomers = identity(primaryUuid, 'jaffle_core', 'jaffle_shop');
const yamlCustomers = identity(yamlUuid, 'lyo', 'lightdash_yaml');

const stagedExplore = (name: string, model: DbtExploreIdentity): Explore => ({
    name,
    label: 'Customers',
    tags: [],
    baseTable: name,
    joinedTables: [],
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    dbtModelIdentity: model,
    tables: {
        [name]: {
            name,
            label: 'Customers',
            database: 'analytics',
            schema: 'public',
            sqlTable: '"analytics"."public"."customers"',
            dimensions: {},
            metrics: {},
            lineageGraph: {},
            originalName: 'customers',
            dbtSourceUuid: model.sourceUuid ?? undefined,
            dbtSourceName: model.sourceName ?? undefined,
            dbtPackageName: model.packageName,
            dbtModelUniqueId: model.uniqueId,
        },
    },
});

const ownedAllocation = (
    name: string,
    sourceKey: string,
    sourceName: string,
    model: DbtExploreIdentity,
) => ({
    explore_name_allocation_uuid: `${name}-uuid`,
    project_uuid: projectUuid,
    name,
    source_key: sourceKey,
    source_name: sourceName,
    package_name: model.packageName,
    model_unique_id: model.uniqueId,
    model_name: model.modelName,
    is_reserved: false,
});

const reservation = (name: string) => ({
    explore_name_allocation_uuid: `${name}-reserved`,
    project_uuid: projectUuid,
    name,
    source_key: '__reserved__',
    source_name: null,
    package_name: '__reserved__',
    model_unique_id: '__reserved__',
    model_name: name,
    is_reserved: true,
});

describe('allocateStagedExploreNames', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    let tracker: Tracker;
    const table = (name: string) => (query: RawQuery) =>
        query.sql.includes(`from "${name}"`) ||
        query.sql.includes(`into "${name}"`);

    const respond = ({
        allocations,
        staged,
        sourceName = 'jaffle_core',
    }: {
        allocations: object[];
        staged: Explore[];
        sourceName?: string;
    }) => {
        tracker.on
            .select(table('projects'))
            .response([
                { dbt_source_uuid: primaryUuid, dbt_source_name: sourceName },
            ]);
        tracker.on
            .select(table('project_dbt_sources'))
            .response([{ project_dbt_source_uuid: yamlUuid, name: 'lyo' }]);
        tracker.on.select(table('cached_explore')).response([]);
        tracker.on
            .select(table('explore_name_allocations'))
            .response(allocations);
        tracker.on.select(table('cached_explore_staging')).response(
            staged.map((explore) => ({
                save_uuid: saveUuid,
                project_uuid: projectUuid,
                name: explore.name,
                table_names: Object.keys(explore.tables),
                explore,
            })),
        );
        tracker.on.delete(table('explore_name_allocations')).response(1);
        tracker.on.insert(table('explore_name_allocations')).response([]);
        tracker.on.delete(table('cached_explore_staging')).response(1);
        tracker.on.insert(table('cached_explore_staging')).response([]);
    };

    const allocate = (models: DbtExploreIdentity[]) =>
        database.transaction((trx) =>
            allocateStagedExploreNames(trx, projectUuid, saveUuid, {
                mode: 'refresh',
                models,
                refreshedSourceUuids: [primaryUuid, yamlUuid],
                warnings: [],
            }),
        );

    const insertedNames = () =>
        tracker.history.insert
            .filter(table('explore_name_allocations'))
            .flatMap((query) =>
                query.bindings.filter((_binding, index) => index % 8 === 3),
            );

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    test('gives the plain name back to a first source that is added back next to a source with a qualified name', async () => {
        respond({
            allocations: [
                ownedAllocation(
                    'lyo__customers',
                    yamlUuid,
                    'lyo',
                    yamlCustomers,
                ),
            ],
            staged: [
                stagedExplore('customers', primaryCustomers),
                stagedExplore('lyo__customers', yamlCustomers),
            ],
        });

        const result = await allocate([primaryCustomers, yamlCustomers]);

        expect(result.names).toEqual(['customers', 'lyo__customers']);
        expect(insertedNames()).toEqual(['customers']);
        expect(
            tracker.history.insert
                .filter(table('explore_name_allocations'))
                .flatMap((query) => query.bindings),
        ).not.toContain('__reserved__');
        expect(result.warnings).toEqual([
            'Model "customers" (model.lightdash_yaml.customers) is assigned explore name "lyo__customers" because "customers" is owned by model "customers" from source "jaffle_core" (model.jaffle_shop.customers).',
        ]);
    });

    test('deletes a reservation that only one source still has and gives that source the plain name', async () => {
        respond({
            allocations: [reservation('customers')],
            staged: [stagedExplore('customers', primaryCustomers)],
        });

        const result = await allocate([primaryCustomers]);

        const releasedReservation = tracker.history.delete.find(
            (query) =>
                table('explore_name_allocations')(query) &&
                query.sql.includes('"is_reserved"'),
        );
        expect(releasedReservation?.sql).toBe(
            'delete from "explore_name_allocations" where "project_uuid" = $1 and "is_reserved" = $2 and "name" in ($3)',
        );
        expect(releasedReservation?.bindings).toEqual([
            projectUuid,
            true,
            'customers',
        ]);
        expect(result.names).toEqual(['customers']);
        expect(insertedNames()).toEqual(['customers']);
    });

    test('names the owner of a plain name by the current name of the first source after a rename', async () => {
        respond({
            sourceName: 'jaffle_core',
            allocations: [
                ownedAllocation(
                    'customers',
                    'primary',
                    'dbt_project',
                    primaryCustomers,
                ),
            ],
            staged: [
                stagedExplore('customers', primaryCustomers),
                stagedExplore('customers', yamlCustomers),
            ],
        });

        const result = await allocate([primaryCustomers, yamlCustomers]);

        const yamlExplore = result.explores.find(
            (explore) => explore.name === 'lyo__customers',
        );
        expect(yamlExplore && !isExploreError(yamlExplore)).toBe(true);
        expect(result.warnings).toEqual([
            'Model "customers" (model.lightdash_yaml.customers) is assigned explore name "lyo__customers" because "customers" is owned by model "customers" from source "jaffle_core" (model.jaffle_shop.customers).',
        ]);
        expect(
            (yamlExplore as Explore).warnings?.map(({ type }) => type),
        ).toEqual([InlineErrorType.EXPLORE_NAME_COLLISION]);
    });
});
