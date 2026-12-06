import {
    CatalogType,
    DefaultSupportedDbtVersion,
    FieldType,
    ProjectType,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { CatalogModel } from '../../../models/CatalogModel/CatalogModel';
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

type CatalogRow = { type: CatalogType; fieldType: FieldType | null };

const table: CatalogRow = { type: CatalogType.Table, fieldType: null };
const dimension: CatalogRow = {
    type: CatalogType.Field,
    fieldType: FieldType.DIMENSION,
};
const metric: CatalogRow = {
    type: CatalogType.Field,
    fieldType: FieldType.METRIC,
};

describe('CatalogModel.hasMetricsInCatalog (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: CatalogModel;
    let organizationId: number;

    const createProject = async (name: string, rows: CatalogRow[]) => {
        const { database } = migrated;
        const [project] = await database('projects')
            .insert({
                name,
                organization_id: organizationId,
                project_type: ProjectType.DEFAULT,
                dbt_connection: null,
                dbt_connection_type: null,
                copied_from_project_uuid: null,
                dbt_version: DefaultSupportedDbtVersion,
                organization_warehouse_credentials_uuid: null,
                created_by_user_uuid: null,
            })
            .returning('project_uuid');
        const [cachedExplore] = await database(CachedExploreTableName)
            .insert({
                project_uuid: project.project_uuid,
                name: 'orders',
                table_names: ['orders'],
                explore: JSON.stringify({}),
            })
            .returning('cached_explore_uuid');
        if (rows.length > 0) {
            await database.raw(
                `INSERT INTO ?? (cached_explore_uuid, project_uuid, name, type, field_type, table_name)
                 SELECT ?, ?, 'row_' || position, row_type, field_type, 'orders'
                 FROM unnest(?::text[], ?::text[]) WITH ORDINALITY AS rows(row_type, field_type, position)`,
                [
                    CatalogTableName,
                    cachedExplore.cached_explore_uuid,
                    project.project_uuid,
                    rows.map(({ type }) => type),
                    rows.map(({ fieldType }) => fieldType),
                ],
            );
        }
        return project.project_uuid;
    };

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 2 });
        model = new CatalogModel({
            database: migrated.database,
            lightdashConfig: lightdashConfigMock,
        });
        const [organization] = await migrated
            .database('organizations')
            .insert({ organization_name: 'Has metrics org' })
            .returning('organization_id');
        organizationId = organization.organization_id;
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('is true for a project with a metric among its other rows', async () => {
        const projectUuid = await createProject('with metric', [
            table,
            dimension,
            dimension,
            metric,
            dimension,
        ]);

        await expect(model.hasMetricsInCatalog(projectUuid)).resolves.toBe(
            true,
        );
    });

    test('is false for a project with only tables and dimensions, whatever other projects hold', async () => {
        await createProject('other project with metrics', [metric, metric]);
        const projectUuid = await createProject('without metric', [
            table,
            dimension,
            dimension,
        ]);

        await expect(model.hasMetricsInCatalog(projectUuid)).resolves.toBe(
            false,
        );
    });

    test('is false for a project with no catalog rows', async () => {
        const projectUuid = await createProject('empty', []);

        await expect(model.hasMetricsInCatalog(projectUuid)).resolves.toBe(
            false,
        );
    });
});
