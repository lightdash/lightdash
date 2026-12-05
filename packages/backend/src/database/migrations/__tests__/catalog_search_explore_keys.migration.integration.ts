import {
    ApiConnectorType,
    CatalogType,
    DefaultSupportedDbtVersion,
    ExploreType,
    ProjectType,
    type Explore,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { CatalogModel } from '../../../models/CatalogModel/CatalogModel';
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

type ExploreKeys = {
    explore_type: string | null;
    explore_live_integration: string | null;
    explore_tags: string[] | null;
};

const { type: defaultType, ...untypedExplore } = validExplore;

const explores: Explore[] = [
    { ...untypedExplore, name: 'untyped' },
    { ...validExplore, name: 'tagged', tags: ['finance', 'core'] },
    {
        ...validExplore,
        name: 'live',
        type: ExploreType.API_SOURCE,
        apiSource: {
            connectionUuid: 'connection-uuid',
            integration: ApiConnectorType.HUBSPOT,
            baseVersion: 1,
            filterGroups: { or: false, nested: false },
            maxDimensions: null,
            maxMetrics: null,
            dateRange: null,
            fields: {},
            incompatible: [],
        },
    },
];

describe('catalog_search explore keys (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: CatalogModel;
    let projectUuid: string;
    const cachedExploreUuids = new Map<string, string>();

    const keysOf = async (exploreName: string): Promise<ExploreKeys[]> => {
        const cachedExploreUuid = cachedExploreUuids.get(exploreName);
        if (cachedExploreUuid === undefined)
            throw new Error(`No cached explore for ${exploreName}`);
        return migrated
            .database(CatalogTableName)
            .where('cached_explore_uuid', cachedExploreUuid)
            .select<ExploreKeys[]>(
                'explore_type',
                'explore_live_integration',
                'explore_tags',
            );
    };

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 4 });
        const { database } = migrated;
        model = new CatalogModel({
            database,
            lightdashConfig: lightdashConfigMock,
        });
        const [organization] = await database('organizations')
            .insert({ organization_name: 'Catalog keys org' })
            .returning('organization_id');
        const [project] = await database('projects')
            .insert({
                name: 'Catalog keys project',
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
        cachedExplores.forEach(({ name, cached_explore_uuid }) =>
            cachedExploreUuids.set(name, cached_explore_uuid),
        );
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('a row written without the keys, as the previous release writes it, keeps them null', async () => {
        const cachedExploreUuid = cachedExploreUuids.get('tagged');
        await migrated.database.raw(
            `INSERT INTO ?? (cached_explore_uuid, project_uuid, name, type, table_name)
             VALUES (?, ?, 'written_by_previous_release', ?, 'a')`,
            [
                CatalogTableName,
                cachedExploreUuid ?? null,
                projectUuid,
                CatalogType.Table,
            ],
        );

        const [row] = await migrated
            .database(CatalogTableName)
            .where('name', 'written_by_previous_release')
            .select<ExploreKeys[]>(
                'explore_type',
                'explore_live_integration',
                'explore_tags',
            );

        expect(row).toEqual({
            explore_type: null,
            explore_live_integration: null,
            explore_tags: null,
        });
    });

    test('indexing the catalog copies the keys of each explore onto its table and field rows', async () => {
        const { catalogInserts } = await model.indexCatalog(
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

        // Each explore has a table row and two visible base-table fields.
        expect(catalogInserts).toHaveLength(explores.length * 3);
        expect(defaultType).toBe(ExploreType.DEFAULT);

        const untyped = await keysOf('untyped');
        expect(untyped).toHaveLength(3);
        untyped.forEach((row) =>
            expect(row).toEqual({
                explore_type: 'default',
                explore_live_integration: null,
                explore_tags: [],
            }),
        );

        const tagged = await keysOf('tagged');
        expect(tagged).toHaveLength(3);
        tagged.forEach((row) =>
            expect(row).toEqual({
                explore_type: 'default',
                explore_live_integration: null,
                explore_tags: ['finance', 'core'],
            }),
        );

        const live = await keysOf('live');
        expect(live).toHaveLength(3);
        live.forEach((row) =>
            expect(row).toEqual({
                explore_type: 'api_source',
                explore_live_integration: 'hubspot',
                explore_tags: [],
            }),
        );
    });
});
