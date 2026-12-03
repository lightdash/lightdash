import knex, { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { DashboardModel } from './DashboardModel';

type FixtureRow = Record<string, string | number | Date | null>;

describe('DashboardModel.findDashboardsForValidation (PostgreSQL)', () => {
    let database: Knex;
    let model: DashboardModel;
    const projectUuid = randomUUID();
    const schema = `dashboard_validation_${randomUUID().replaceAll('-', '')}`;

    beforeAll(async () => {
        if (!process.env.PGDATABASE) {
            throw new Error('Set PG connection variables for PostgreSQL tests');
        }
        database = knex({
            client: 'pg',
            connection: {
                host: process.env.PGHOST,
                port: Number(process.env.PGPORT ?? 5432),
                user: process.env.PGUSER,
                password: process.env.PGPASSWORD,
                database: process.env.PGDATABASE,
            },
            searchPath: [schema],
            pool: { min: 0, max: 1 },
        });
        await database.schema.createSchema(schema);
        await database.raw(`
            CREATE TABLE projects (project_id integer PRIMARY KEY, project_uuid uuid);
            CREATE TABLE spaces (space_id integer PRIMARY KEY, project_id integer);
            CREATE TABLE dashboards (
                dashboard_id serial PRIMARY KEY, dashboard_uuid uuid, name text,
                space_id integer, deleted_at timestamptz
            );
            CREATE TABLE dashboard_versions (dashboard_version_id serial PRIMARY KEY, dashboard_id integer);
            CREATE TABLE dashboard_views (dashboard_version_id integer, filters jsonb, parameters jsonb);
            CREATE TABLE dashboard_tile_charts (
                dashboard_version_id integer, dashboard_tile_uuid uuid, saved_chart_id integer
            );
            CREATE TABLE saved_queries (
                saved_query_id serial PRIMARY KEY, saved_query_uuid uuid, deleted_at timestamptz
            );
            CREATE TABLE saved_queries_versions (
                saved_queries_version_id serial PRIMARY KEY, saved_query_id integer, created_at timestamptz
            );
            CREATE TABLE saved_queries_version_custom_sql_dimensions (
                saved_queries_version_id integer, id text, "table" text
            );
        `);
        await database<FixtureRow>('projects').insert({
            project_id: 1,
            project_uuid: projectUuid,
        });
        await database<FixtureRow>('spaces').insert({
            space_id: 1,
            project_id: 1,
        });
        model = new DashboardModel({ database });
    });

    afterAll(async () => {
        if (database) {
            await database.schema.dropSchemaIfExists(schema, true);
            await database.destroy();
        }
    });

    // Versions are inserted oldest id first, each with its own created_at
    const addChart = async (
        versions: { createdAt: string; customDimensionIds: string[] }[],
    ): Promise<number> => {
        const [{ saved_query_id: chartId }] = await database<FixtureRow>(
            'saved_queries',
        )
            .insert({ saved_query_uuid: randomUUID() })
            .returning(['saved_query_id']);
        const versionRows = await database<FixtureRow>('saved_queries_versions')
            .insert(
                versions.map(({ createdAt }) => ({
                    saved_query_id: chartId,
                    created_at: createdAt,
                })),
            )
            .returning(['saved_queries_version_id']);
        const dimensions = versions.flatMap(({ customDimensionIds }, index) =>
            customDimensionIds.map((id) => ({
                saved_queries_version_id:
                    versionRows[index].saved_queries_version_id,
                id,
                table: 'orders',
            })),
        );
        if (dimensions.length > 0) {
            await database<FixtureRow>(
                'saved_queries_version_custom_sql_dimensions',
            ).insert(dimensions);
        }
        return Number(chartId);
    };

    const addDashboard = async (
        tiles: { tileUuid: string; chartId: number }[],
    ): Promise<string> => {
        const dashboardUuid = randomUUID();
        const [{ dashboard_id: dashboardId }] = await database<FixtureRow>(
            'dashboards',
        )
            .insert({ dashboard_uuid: dashboardUuid, name: 'd', space_id: 1 })
            .returning(['dashboard_id']);
        const [{ dashboard_version_id: versionId }] =
            await database<FixtureRow>('dashboard_versions')
                .insert({ dashboard_id: dashboardId })
                .returning(['dashboard_version_id']);
        await database<FixtureRow>('dashboard_views').insert({
            dashboard_version_id: versionId,
            filters: JSON.stringify({
                dimensions: [],
                metrics: [],
                tableCalculations: [],
            }),
            parameters: null,
        });
        await database<FixtureRow>('dashboard_tile_charts').insert(
            tiles.map(({ tileUuid, chartId }) => ({
                dashboard_version_id: versionId,
                dashboard_tile_uuid: tileUuid,
                saved_chart_id: chartId,
            })),
        );
        return dashboardUuid;
    };

    it('maps each chart tile to the custom SQL dimensions of its chart latest version only', async () => {
        const withDimension = await addChart([
            { createdAt: '2026-01-01', customDimensionIds: ['old_segment'] },
            { createdAt: '2026-01-02', customDimensionIds: ['segment'] },
        ]);
        const withoutDimension = await addChart([
            { createdAt: '2026-01-01', customDimensionIds: ['dropped'] },
            { createdAt: '2026-01-02', customDimensionIds: [] },
        ]);
        const tileA = randomUUID();
        const tileB = randomUUID();
        const dashboardUuid = await addDashboard([
            { tileUuid: tileA, chartId: withDimension },
            { tileUuid: tileB, chartId: withoutDimension },
        ]);

        const [dashboard] = await model.findDashboardsForValidation(
            projectUuid,
            dashboardUuid,
        );

        expect(dashboard.customDimensionsByTile).toEqual({
            [tileA]: [{ id: 'segment', table: 'orders' }],
            [tileB]: [],
        });
    });

    it('takes the highest version id as latest, like the chart available filters', async () => {
        const chart = await addChart([
            { createdAt: '2026-01-02', customDimensionIds: ['older_id'] },
            { createdAt: '2026-01-01', customDimensionIds: ['newer_id'] },
        ]);
        const tile = randomUUID();
        const dashboardUuid = await addDashboard([
            { tileUuid: tile, chartId: chart },
        ]);

        const [dashboard] = await model.findDashboardsForValidation(
            projectUuid,
            dashboardUuid,
        );

        expect(dashboard.customDimensionsByTile).toEqual({
            [tile]: [{ id: 'newer_id', table: 'orders' }],
        });
    });
});
