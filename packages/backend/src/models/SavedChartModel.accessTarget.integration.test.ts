import {
    ChartKind,
    ChartType,
    DefaultSupportedDbtVersion,
    NotFoundError,
    ProjectType,
} from '@lightdash/common';
import { randomUUID } from 'node:crypto';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { SavedChartModel } from './SavedChartModel';

vi.mock('../config/lightdashConfig', async () => ({
    lightdashConfig: (await import('../config/lightdashConfig.mock'))
        .lightdashConfigMock,
}));

type LookupOptions = Parameters<SavedChartModel['getAccessTarget']>[1];

type Project = {
    projectUuid: string;
    spaceId: number;
    spaceUuid: string;
};

describe('SavedChartModel.getAccessTarget (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: SavedChartModel;
    let home: Project;
    let sibling: Project;
    let dashboardUuid: string;

    const insertRow = async (
        tableName: string,
        row: Record<string, string | number | boolean | Date | null>,
    ): Promise<Record<string, string>> => {
        const [inserted] = await migrated
            .database<typeof row>(tableName)
            .insert(row)
            .returning('*');
        return inserted as Record<string, string>;
    };

    const createProject = async (
        organizationId: number,
        name: string,
    ): Promise<Project> => {
        const project = await insertRow('projects', {
            name,
            organization_id: organizationId,
            project_type: ProjectType.DEFAULT,
            dbt_version: DefaultSupportedDbtVersion,
        });
        const space = await insertRow('spaces', {
            name: `${name} space`,
            slug: `space-${randomUUID()}`,
            path: 'space',
            project_id: project.project_id,
            parent_space_uuid: null,
            inherit_parent_permissions: true,
            is_default_user_space: false,
        });
        return {
            projectUuid: project.project_uuid,
            spaceId: Number(space.space_id),
            spaceUuid: space.space_uuid,
        };
    };

    const createChart = async (
        project: Project,
        {
            inDashboard = false,
            slug = `chart-${randomUUID()}`,
            versionCreatedAt = '2026-01-01',
            deleted = false,
        }: {
            inDashboard?: boolean;
            slug?: string;
            /** `null` leaves the chart without any version. */
            versionCreatedAt?: string | null;
            deleted?: boolean;
        } = {},
    ) => {
        const chart = await insertRow('saved_queries', {
            name: `Chart ${slug}`,
            slug,
            space_id: inDashboard ? null : project.spaceId,
            dashboard_uuid: inDashboard ? dashboardUuid : null,
            project_uuid: project.projectUuid,
            last_version_chart_kind: ChartKind.VERTICAL_BAR,
            deleted_at: deleted ? new Date() : null,
        });
        if (versionCreatedAt !== null) {
            await insertRow('saved_queries_versions', {
                saved_query_id: chart.saved_query_id,
                explore_name: 'orders',
                filters: '{}',
                row_limit: 500,
                chart_type: ChartType.CARTESIAN,
                created_at: versionCreatedAt,
            });
        }
        return { uuid: chart.saved_query_uuid, slug };
    };

    /** The same lookup through the full chart load, cut to what an access check reads. */
    const viaGet = async (identifier: string, options?: LookupOptions) => {
        const chart = await model.get(identifier, undefined, options);
        return {
            uuid: chart.uuid,
            projectUuid: chart.projectUuid,
            organizationUuid: chart.organizationUuid,
            spaceUuid: chart.spaceUuid,
            dashboardUuid: chart.dashboardUuid,
        };
    };

    const expectSameChart = async (
        identifier: string,
        options?: LookupOptions,
    ) => {
        const expected = await viaGet(identifier, options);
        await expect(
            model.getAccessTarget(identifier, options),
        ).resolves.toEqual(expected);
        return expected;
    };

    const expectBothNotFound = async (
        identifier: string,
        options?: LookupOptions,
    ) => {
        await expect(viaGet(identifier, options)).rejects.toThrow(
            NotFoundError,
        );
        await expect(
            model.getAccessTarget(identifier, options),
        ).rejects.toThrow(NotFoundError);
    };

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 8 });
        model = new SavedChartModel({
            database: migrated.database,
            lightdashConfig: lightdashConfigMock,
        });
        const [organization] = await migrated
            .database('organizations')
            .insert({ organization_name: 'Chart access org' })
            .returning('organization_id');
        home = await createProject(organization.organization_id, 'Home');
        sibling = await createProject(organization.organization_id, 'Sibling');
        const dashboard = await insertRow('dashboards', {
            name: 'Dashboard',
            slug: `dashboard-${randomUUID()}`,
            space_id: home.spaceId,
            project_uuid: home.projectUuid,
        });
        dashboardUuid = dashboard.dashboard_uuid;
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('a chart in a space resolves like get, with or without a project', async () => {
        const chart = await createChart(home);

        const target = await expectSameChart(chart.uuid, {
            projectUuid: home.projectUuid,
        });
        await expectSameChart(chart.uuid);

        expect(target).toMatchObject({
            uuid: chart.uuid,
            projectUuid: home.projectUuid,
            spaceUuid: home.spaceUuid,
            dashboardUuid: null,
        });
    });

    test('a dashboard chart takes the space of its dashboard', async () => {
        const chart = await createChart(home, { inDashboard: true });

        const target = await expectSameChart(chart.uuid, {
            projectUuid: home.projectUuid,
        });

        expect(target).toMatchObject({
            spaceUuid: home.spaceUuid,
            dashboardUuid,
        });
    });

    test('current and historical slugs resolve like get', async () => {
        const chart = await createChart(home);
        const oldSlug = `old-${randomUUID()}`;
        await insertRow('saved_query_slug_mappings', {
            project_uuid: home.projectUuid,
            saved_query_uuid: chart.uuid,
            slug: oldSlug,
        });

        await expectSameChart(chart.slug, { projectUuid: home.projectUuid });
        await expectSameChart(oldSlug, { projectUuid: home.projectUuid });
    });

    test('a chart in another project is not found', async () => {
        const chart = await createChart(sibling);

        await expectSameChart(chart.uuid, {
            projectUuid: sibling.projectUuid,
        });
        await expectBothNotFound(chart.uuid, {
            projectUuid: home.projectUuid,
        });
    });

    test('a deleted chart is found only when asked for', async () => {
        const chart = await createChart(home, { deleted: true });

        await expectBothNotFound(chart.uuid, {
            projectUuid: home.projectUuid,
        });
        await expectSameChart(chart.uuid, {
            projectUuid: home.projectUuid,
            deleted: true,
        });
        await expectSameChart(chart.uuid, {
            projectUuid: home.projectUuid,
            deleted: 'any',
        });
    });

    test('a chart with no version is not found', async () => {
        const chart = await createChart(home, { versionCreatedAt: null });

        await expectBothNotFound(chart.uuid, {
            projectUuid: home.projectUuid,
        });
    });

    test('a uuid that is also the slug of another chart picks the same chart as get', async () => {
        const older = await createChart(home, {
            versionCreatedAt: '2026-01-01',
        });
        const newerNamedAfterIt = await createChart(home, {
            slug: older.uuid,
            versionCreatedAt: '2026-02-01',
        });

        const target = await expectSameChart(older.uuid, {
            projectUuid: home.projectUuid,
        });

        expect(target.uuid).toBe(newerNamedAfterIt.uuid);
    });
});
