import {
    ApiConnectorType,
    CatalogType,
    DefaultSupportedDbtVersion,
    ExploreType,
    ProjectType,
    TableSelectionType,
    type Explore,
    type TablesConfiguration,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import {
    CatalogModel,
    CatalogSearchContext,
} from '../../../models/CatalogModel/CatalogModel';
import { validExplore } from '../../../services/ProjectService/ProjectService.mock';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../testing/migratedDatabase';
import { CatalogTableName } from '../../entities/catalog';
import { CachedExploreTableName } from '../../entities/projects';

vi.mock('../../../config/lightdashConfig', async () => ({
    lightdashConfig: (await import('../../../config/lightdashConfig.mock'))
        .lightdashConfigMock,
}));

const inTable = <T extends { table: string }>(
    fields: Record<string, T>,
    table: string,
): Record<string, T> =>
    Object.fromEntries(
        Object.entries(fields).map(([name, field]) => [
            name,
            { ...field, table },
        ]),
    );

/** An explore of its own base table, so table names tell explores apart. */
const buildExplore = (name: string, overrides: Partial<Explore>): Explore => ({
    ...validExplore,
    name,
    label: name,
    baseTable: name,
    joinedTables: [],
    tables: {
        [name]: {
            ...validExplore.tables.a,
            name,
            label: name,
            dimensions: inTable(validExplore.tables.a.dimensions, name),
            metrics: inTable(validExplore.tables.a.metrics, name),
        },
    },
    ...overrides,
});

const liveSource = (integration: ApiConnectorType): Partial<Explore> => ({
    type: ExploreType.API_SOURCE,
    apiSource: {
        connectionUuid: 'connection-uuid',
        integration,
        baseVersion: 1,
        filterGroups: { or: false, nested: false },
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        fields: {},
        incompatible: [],
    },
});

const { type: defaultType, ...untypedValidExplore } = buildExplore('untyped', {
    tags: ['finance', 'ops'],
});

const explores: Explore[] = [
    buildExplore('finance', { tags: ['finance'] }),
    buildExplore('plain', { tags: [] }),
    untypedValidExplore,
    buildExplore('hubspot_live', liveSource(ApiConnectorType.HUBSPOT)),
    buildExplore('posthog_live', {
        ...liveSource(ApiConnectorType.POSTHOG),
        tags: ['finance'],
    }),
];

const tableSelections: TablesConfiguration['tableSelection'][] = [
    { type: TableSelectionType.ALL, value: null },
    { type: TableSelectionType.WITH_TAGS, value: ['finance'] },
    { type: TableSelectionType.WITH_TAGS, value: ['missing'] },
    { type: TableSelectionType.WITH_TAGS, value: null },
    { type: TableSelectionType.WITH_NAMES, value: ['plain', 'untyped'] },
    { type: TableSelectionType.WITH_NAMES, value: [] },
];

const excludedIntegrationSets: ApiConnectorType[][] = [
    [],
    [ApiConnectorType.HUBSPOT],
    [ApiConnectorType.HUBSPOT, ApiConnectorType.POSTHOG],
];

const tagFilters: (string[] | undefined)[] = [
    undefined,
    ['finance'],
    ['ops', 'missing'],
];

type Scenario = {
    type: CatalogType;
    tableSelection: TablesConfiguration['tableSelection'];
    excludedIntegrations: ApiConnectorType[];
    tags: string[] | undefined;
};

const scenarios: Scenario[] = [CatalogType.Table, CatalogType.Field].flatMap(
    (type) =>
        tableSelections.flatMap((tableSelection) =>
            excludedIntegrationSets.flatMap((excludedIntegrations) =>
                tagFilters.map((tags) => ({
                    type,
                    tableSelection,
                    excludedIntegrations,
                    tags,
                })),
            ),
        ),
);

type KeyRow = {
    catalog_search_uuid: string;
    table_name: string;
    explore_type: string | null;
    explore_live_integration: string | null;
    explore_tags: string[] | null;
};

describe('catalog search on copied explore keys (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: CatalogModel;
    let projectUuid: string;
    let copiedKeys: KeyRow[];

    /** The explores a scenario finds, and the exact rows, in a stable order. */
    const search = async (scenario: Scenario) => {
        const { data } = await model.search({
            projectUuid,
            catalogSearch: { type: scenario.type },
            tablesConfiguration: { tableSelection: scenario.tableSelection },
            userAttributes: {},
            context: CatalogSearchContext.CATALOG,
            excludedIntegrations: new Set(scenario.excludedIntegrations),
            tags: scenario.tags,
        });
        return {
            rows: data.map(({ catalogSearchUuid }) => catalogSearchUuid).sort(),
            explores: [
                ...new Set(
                    data.map((item) =>
                        item.type === CatalogType.Table
                            ? item.name
                            : item.tableName,
                    ),
                ),
            ].sort(),
        };
    };

    const searchAll = async () => {
        const results: Awaited<ReturnType<typeof search>>[] = [];
        await scenarios.reduce(async (previous, scenario) => {
            await previous;
            results.push(await search(scenario));
        }, Promise.resolve());
        return results;
    };

    /** Leaves the rows as a release before the copy wrote them: without keys. */
    const dropCopiedKeys = (tableNames?: string[]) =>
        migrated
            .database<KeyRow & { project_uuid: string }>(CatalogTableName)
            .where('project_uuid', projectUuid)
            .modify((query) => {
                if (tableNames) void query.whereIn('table_name', tableNames);
            })
            .update({
                explore_type: null,
                explore_live_integration: null,
                explore_tags: null,
            });

    const restoreCopiedKeys = () =>
        copiedKeys.reduce(async (previous, row) => {
            await previous;
            await migrated
                .database<KeyRow>(CatalogTableName)
                .where('catalog_search_uuid', row.catalog_search_uuid)
                .update({
                    explore_type: row.explore_type,
                    explore_live_integration: row.explore_live_integration,
                    explore_tags: row.explore_tags,
                });
        }, Promise.resolve());

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 4 });
        const { database } = migrated;
        model = new CatalogModel({
            database,
            lightdashConfig: lightdashConfigMock,
        });
        const [organization] = await database('organizations')
            .insert({ organization_name: 'Catalog search org' })
            .returning('organization_id');
        const [project] = await database('projects')
            .insert({
                name: 'Catalog search project',
                organization_id: organization.organization_id,
                project_type: ProjectType.DEFAULT,
                dbt_connection: null,
                dbt_connection_type: null,
                copied_from_project_uuid: null,
                dbt_version: DefaultSupportedDbtVersion,
                organization_warehouse_credentials_uuid: null,
                created_by_user_uuid: null,
            })
            .returning('project_uuid');
        projectUuid = project.project_uuid;
        const cachedExplores = await database(CachedExploreTableName)
            .insert(
                explores.map((explore) => ({
                    project_uuid: projectUuid,
                    name: explore.name,
                    table_names: Object.keys(explore.tables),
                    explore: JSON.stringify(explore),
                })),
            )
            .returning(['name', 'cached_explore_uuid']);
        const cachedExploreUuids = new Map(
            cachedExplores.map(({ name, cached_explore_uuid }) => [
                name,
                cached_explore_uuid,
            ]),
        );
        await model.indexCatalog(
            projectUuid,
            Object.fromEntries(
                explores.map((explore) => [
                    cachedExploreUuids.get(explore.name),
                    explore,
                ]),
            ),
            [],
            undefined,
        );
        copiedKeys = await database(CatalogTableName)
            .where('project_uuid', projectUuid)
            .select<KeyRow[]>(
                'catalog_search_uuid',
                'table_name',
                'explore_type',
                'explore_live_integration',
                'explore_tags',
            );
    });

    afterEach(async () => {
        await restoreCopiedKeys();
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('the fixture is indexed with copied keys', () => {
        expect(defaultType).toBe(ExploreType.DEFAULT);
        // A table row and two visible fields per explore.
        expect(copiedKeys).toHaveLength(explores.length * 3);
        copiedKeys.forEach((row) => expect(row.explore_type).not.toBeNull());
    });

    test.each([
        {
            name: 'no filter finds every explore',
            scenario: {
                tableSelection: tableSelections[0],
                excludedIntegrations: [],
                tags: undefined,
            },
            expected: [
                'finance',
                'hubspot_live',
                'plain',
                'posthog_live',
                'untyped',
            ],
        },
        {
            name: 'a turned-off integration hides only its explores',
            scenario: {
                tableSelection: tableSelections[0],
                excludedIntegrations: [ApiConnectorType.HUBSPOT],
                tags: undefined,
            },
            expected: ['finance', 'plain', 'posthog_live', 'untyped'],
        },
        {
            name: 'selection by tag keeps tagged explores and every live source',
            scenario: {
                tableSelection: tableSelections[1],
                excludedIntegrations: [],
                tags: undefined,
            },
            expected: ['finance', 'hubspot_live', 'posthog_live', 'untyped'],
        },
        {
            name: 'selection by name keeps named explores and every live source',
            scenario: {
                tableSelection: tableSelections[4],
                excludedIntegrations: [],
                tags: undefined,
            },
            expected: ['hubspot_live', 'plain', 'posthog_live', 'untyped'],
        },
        {
            name: 'the tag filter keeps explores carrying any of the tags',
            scenario: {
                tableSelection: tableSelections[0],
                excludedIntegrations: [],
                tags: ['ops', 'missing'],
            },
            expected: ['untyped'],
        },
    ])('$name', async ({ scenario, expected }) => {
        const tables = { ...scenario, type: CatalogType.Table };
        const fields = { ...scenario, type: CatalogType.Field };

        await expect(search(tables)).resolves.toMatchObject({
            explores: expected,
        });
        await expect(search(fields)).resolves.toMatchObject({
            explores: expected,
        });

        await dropCopiedKeys();

        await expect(search(tables)).resolves.toMatchObject({
            explores: expected,
        });
        await expect(search(fields)).resolves.toMatchObject({
            explores: expected,
        });
    });

    test('every scenario finds the same rows from the copied keys as from the explore JSON', async () => {
        const fromCopiedKeys = await searchAll();

        await dropCopiedKeys();
        const fromExploreJson = await searchAll();

        expect(fromCopiedKeys).toEqual(fromExploreJson);
        // The matrix must not be vacuous: scenarios differ from each other.
        expect(
            new Set(fromCopiedKeys.map(({ rows }) => rows.join())).size,
        ).toBeGreaterThan(10);
    });

    test('a project with some rows not yet re-indexed finds the same rows', async () => {
        const fromCopiedKeys = await searchAll();

        await dropCopiedKeys(['finance', 'hubspot_live', 'untyped']);
        const fromMixedRows = await searchAll();

        expect(fromMixedRows).toEqual(fromCopiedKeys);
    });
});
