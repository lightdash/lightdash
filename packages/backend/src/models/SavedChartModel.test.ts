import { AnyType, MetricType, NotFoundError } from '@lightdash/common';
import knex from 'knex';
import type { Knex } from 'knex';
import { getTracker, MockClient, Tracker } from 'knex-mock-client';
import { DatabaseError } from 'pg';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import {
    DashboardsTableName,
    DashboardTileChartTableName,
} from '../database/entities/dashboards';
import { SavedChartsTableName } from '../database/entities/savedCharts';
import { SavedChartSlugMappingsTableName } from '../database/entities/savedChartSlugMappings';
import { SpaceTableName } from '../database/entities/spaces';
import { createSavedChart, SavedChartModel } from './SavedChartModel';
import { chartSummary } from './SavedChartModel.mock';

const projectSlugUniqueViolation = (): DatabaseError => {
    const error = new DatabaseError('duplicate chart slug', 0, 'error');
    error.code = '23505';
    error.constraint = 'saved_queries_project_uuid_slug_unique';
    return error;
};

describe('createSavedChart', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const chartInput = {
        name: 'Orders',
        description: undefined,
        tableName: 'orders',
        metricQuery: {
            dimensions: [],
            metrics: [],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
        },
        tableConfig: { columnOrder: [] },
        chartConfig: { type: 'table', config: {} },
        slug: 'orders',
        updatedByUser: null,
    } as AnyType;
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    beforeEach(() => {
        tracker.on.select('pg_advisory_xact_lock').response({});
        vi.spyOn(database, 'transaction').mockImplementation(((
            callback: AnyType,
        ) => callback(database)) as AnyType);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        tracker.reset();
    });

    test('writes project_uuid and validates the destination project', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const spaceUuid = '33333333-3333-4333-8333-333333333333';

        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on
            .insert(SavedChartsTableName)
            .responseOnce([
                { saved_query_id: 11, saved_query_uuid: 'chart-uuid' },
            ]);
        tracker.on
            .insert('saved_queries_versions')
            .responseOnce([{ saved_queries_version_id: 13 }]);

        await createSavedChart(
            database,
            projectUuid,
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                spaceUuid,
                dashboardUuid: null,
            },
        );

        const spaceQuery = tracker.history.select.find((query) =>
            query.sql.includes(`from "${SpaceTableName}"`),
        );
        expect(spaceQuery?.bindings).toContain(spaceUuid);
        expect(spaceQuery?.bindings).toContain(projectUuid);

        const chartInsert = tracker.history.insert.find((query) =>
            query.sql.includes(`into "${SavedChartsTableName}"`),
        );
        expect(chartInsert?.sql).toContain('"project_uuid"');
        expect(chartInsert?.bindings).toContain(projectUuid);
    });

    test('writes project_uuid for charts created in dashboards', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const dashboardUuid = '44444444-4444-4444-8444-444444444444';

        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
        tracker.on
            .select(DashboardsTableName)
            .responseOnce([{ dashboard_uuid: dashboardUuid }]);
        tracker.on
            .insert(SavedChartsTableName)
            .responseOnce([
                { saved_query_id: 11, saved_query_uuid: 'chart-uuid' },
            ]);
        tracker.on
            .insert('saved_queries_versions')
            .responseOnce([{ saved_queries_version_id: 13 }]);

        await createSavedChart(
            database,
            projectUuid,
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                dashboardUuid,
            },
        );

        const dashboardQuery = tracker.history.select.find((query) =>
            query.sql.includes(`from "${DashboardsTableName}"`),
        );
        expect(dashboardQuery?.bindings).toContain(dashboardUuid);
        expect(dashboardQuery?.bindings).toContain(projectUuid);

        const chartInsert = tracker.history.insert.find((query) =>
            query.sql.includes(`into "${SavedChartsTableName}"`),
        );
        expect(chartInsert?.sql).toContain('"project_uuid"');
        expect(chartInsert?.bindings).toContain(projectUuid);
        expect(chartInsert?.bindings).toContain(dashboardUuid);
    });

    test('generates a unique slug within the project', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const spaceUuid = '33333333-3333-4333-8333-333333333333';

        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ slug: 'orders' }]);
        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on
            .insert(SavedChartsTableName)
            .responseOnce([
                { saved_query_id: 11, saved_query_uuid: 'chart-uuid' },
            ]);
        tracker.on
            .insert('saved_queries_versions')
            .responseOnce([{ saved_queries_version_id: 13 }]);

        await createSavedChart(
            database,
            projectUuid,
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                spaceUuid,
                dashboardUuid: null,
            },
        );

        const slugQuery = tracker.history.select.find((query) =>
            query.sql.includes(`from "${SavedChartsTableName}"`),
        );
        expect(slugQuery?.sql).toContain(
            `"${SavedChartsTableName}"."project_uuid"`,
        );
        expect(slugQuery?.bindings).toContain(projectUuid);

        const chartInsert = tracker.history.insert.find((query) =>
            query.sql.includes(`into "${SavedChartsTableName}"`),
        );
        expect(chartInsert?.bindings).toContain('orders-1');
    });

    test('returns an active chart that already has a forced slug', async () => {
        tracker.on.select(SavedChartsTableName).responseOnce([
            {
                saved_query_uuid: 'existing-chart-uuid',
                deleted_at: null,
            },
        ]);

        const result = await createSavedChart(
            database,
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                spaceUuid: '33333333-3333-4333-8333-333333333333',
                dashboardUuid: null,
                forceSlug: true,
            },
        );

        expect(result).toBe('existing-chart-uuid');
        expect(tracker.history.insert).toHaveLength(0);
    });

    test('returns an active chart that owns a forced historical slug', async () => {
        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([
            {
                saved_query_uuid: 'existing-chart-uuid',
                deleted_at: null,
            },
        ]);

        const result = await createSavedChart(
            database,
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                spaceUuid: '33333333-3333-4333-8333-333333333333',
                dashboardUuid: null,
                forceSlug: true,
            },
        );

        expect(result).toBe('existing-chart-uuid');
        expect(tracker.history.insert).toHaveLength(0);
        expect(
            tracker.history.select.some((query) =>
                query.sql.includes(SavedChartSlugMappingsTableName),
            ),
        ).toBe(true);
    });

    test('revives a deleted chart that owns a forced slug', async () => {
        tracker.on.select(SavedChartsTableName).responseOnce([
            {
                saved_query_uuid: 'deleted-chart-uuid',
                deleted_at: new Date(),
            },
        ]);
        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on
            .update(SavedChartsTableName)
            .responseOnce([
                { saved_query_id: 11, saved_query_uuid: 'deleted-chart-uuid' },
            ]);
        tracker.on
            .insert('saved_queries_versions')
            .responseOnce([{ saved_queries_version_id: 13 }]);

        const result = await createSavedChart(
            database,
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                spaceUuid: '33333333-3333-4333-8333-333333333333',
                dashboardUuid: null,
                forceSlug: true,
            },
        );

        expect(result).toBe('deleted-chart-uuid');
        expect(
            tracker.history.insert.some((query) =>
                query.sql.includes(`into "${SavedChartsTableName}"`),
            ),
        ).toBe(false);
        const revive = tracker.history.update.find((query) =>
            query.sql.includes(`update "${SavedChartsTableName}"`),
        );
        expect(revive?.sql).toContain('"deleted_at" = $');
        expect(revive?.sql).not.toContain('"slug"');
        expect(revive?.bindings).toEqual(
            expect.arrayContaining([7, 'deleted-chart-uuid']),
        );
        const versionInsert = tracker.history.insert.find((query) =>
            query.sql.includes('into "saved_queries_versions"'),
        );
        expect(versionInsert?.bindings).toContain(11);
    });

    test('preserves a long forced slug', async () => {
        tracker.on.select(SavedChartsTableName).responseOnce([
            {
                saved_query_uuid: 'existing-chart-uuid',
                deleted_at: null,
            },
        ]);

        const result = await createSavedChart(
            database,
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                slug: '🌠'.repeat(300),
                spaceUuid: '33333333-3333-4333-8333-333333333333',
                dashboardUuid: null,
                forceSlug: true,
            },
        );

        expect(result).toBe('existing-chart-uuid');
    });

    test('retries a normal create after the database detects a slug race', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const spaceUuid = '33333333-3333-4333-8333-333333333333';

        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ saved_query_id: 10 }]);
        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on
            .insert(SavedChartsTableName)
            .simulateErrorOnce(projectSlugUniqueViolation());
        tracker.on
            .insert(SavedChartsTableName)
            .responseOnce([
                { saved_query_id: 11, saved_query_uuid: 'chart-uuid' },
            ]);
        tracker.on
            .insert('saved_queries_versions')
            .responseOnce([{ saved_queries_version_id: 13 }]);

        const result = await createSavedChart(
            database,
            projectUuid,
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                spaceUuid,
                dashboardUuid: null,
            },
        );

        expect(result).toBe('chart-uuid');
        const successfulInsert = tracker.history.insert.at(-2);
        expect(successfulInsert?.bindings).toContain('orders-1');
    });

    test('resolves a forced-slug race to the chart committed by the other writer', async () => {
        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on.select(SavedChartsTableName).responseOnce([
            {
                saved_query_uuid: 'racing-chart-uuid',
                deleted_at: null,
            },
        ]);
        tracker.on
            .insert(SavedChartsTableName)
            .simulateErrorOnce(projectSlugUniqueViolation());

        const result = await createSavedChart(
            database,
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                spaceUuid: '33333333-3333-4333-8333-333333333333',
                dashboardUuid: null,
                forceSlug: true,
            },
        );

        expect(result).toBe('racing-chart-uuid');
        expect(tracker.history.insert).toHaveLength(1);
    });

    test('reconciles a forced slug after the final retry loses a race', async () => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            tracker.on.select(SavedChartsTableName).responseOnce([]);
            tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
            tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
            tracker.on
                .insert(SavedChartsTableName)
                .simulateErrorOnce(projectSlugUniqueViolation());
            tracker.on.select(SavedChartsTableName).responseOnce(
                attempt === 2
                    ? [
                          {
                              saved_query_uuid: 'final-racing-chart-uuid',
                              deleted_at: null,
                          },
                      ]
                    : [],
            );
            if (attempt < 2) {
                tracker.on
                    .select(SavedChartSlugMappingsTableName)
                    .responseOnce([]);
            }
        }

        const result = await createSavedChart(
            database,
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',
            {
                ...chartInput,
                spaceUuid: '33333333-3333-4333-8333-333333333333',
                dashboardUuid: null,
                forceSlug: true,
            },
        );

        expect(result).toBe('final-racing-chart-uuid');
        expect(tracker.history.insert).toHaveLength(3);
    });
});

describe('renameSlug', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SavedChartModel({
        database,
        lightdashConfig: lightdashConfigMock,
    });
    const projectUuid = '22222222-2222-4222-8222-222222222222';
    const chartUuid = '11111111-1111-4111-8111-111111111111';
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    beforeEach(() => {
        tracker.on.select('pg_advisory_xact_lock').response({});
        vi.spyOn(database, 'transaction').mockImplementation(((
            callback: AnyType,
        ) => callback(database)) as AnyType);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        tracker.reset();
    });

    test('renames the canonical slug and records the previous slug as an alias', async () => {
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid, deleted_at: null }]);
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ slug: 'old-orders' }]);
        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
        tracker.on
            .insert(SavedChartSlugMappingsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid }]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);

        await model.renameSlug({
            projectUuid,
            savedChartUuid: chartUuid,
            from: 'old-orders',
            to: 'new-orders',
        });

        const aliasInsert = tracker.history.insert.find((query) =>
            query.sql.includes(SavedChartSlugMappingsTableName),
        );
        expect(aliasInsert?.bindings).toEqual(
            expect.arrayContaining([projectUuid, chartUuid, 'old-orders']),
        );
        const [chartUpdate] = tracker.history.update;
        expect(chartUpdate.bindings).toEqual(
            expect.arrayContaining([
                'new-orders',
                projectUuid,
                chartUuid,
                'old-orders',
            ]),
        );
    });

    test('uses a supplied transaction without starting a nested transaction', async () => {
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid, deleted_at: null }]);
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ slug: 'old-orders' }]);
        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on.select(SavedChartSlugMappingsTableName).responseOnce([]);
        tracker.on
            .insert(SavedChartSlugMappingsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid }]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);

        await model.renameSlug(
            {
                projectUuid,
                savedChartUuid: chartUuid,
                from: 'old-orders',
                to: 'new-orders',
            },
            database as unknown as Knex.Transaction,
        );

        expect(database.transaction).not.toHaveBeenCalled();
        expect(tracker.history.insert).toHaveLength(1);
        expect(tracker.history.update).toHaveLength(1);
    });

    test('treats an alias-to-current replay as idempotent', async () => {
        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on
            .select(SavedChartSlugMappingsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid, deleted_at: null }]);
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ slug: 'new-orders' }]);

        await model.renameSlug({
            projectUuid,
            savedChartUuid: chartUuid,
            from: 'old-orders',
            to: 'new-orders',
        });

        expect(tracker.history.insert).toHaveLength(0);
        expect(tracker.history.update).toHaveLength(0);
        expect(tracker.history.delete).toHaveLength(0);
    });

    test('rejects a target slug owned by another chart before writing', async () => {
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid, deleted_at: null }]);
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ slug: 'old-orders' }]);
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([
                { saved_query_uuid: 'another-chart-uuid', deleted_at: null },
            ]);

        await expect(
            model.renameSlug({
                projectUuid,
                savedChartUuid: chartUuid,
                from: 'old-orders',
                to: 'existing-orders',
            }),
        ).rejects.toThrow(
            'Chart slug "existing-orders" is already in use in this project',
        );

        expect(tracker.history.insert).toHaveLength(0);
        expect(tracker.history.update).toHaveLength(0);
        expect(tracker.history.delete).toHaveLength(0);
    });

    test('renames back to an alias owned by the same chart', async () => {
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid, deleted_at: null }]);
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ slug: 'new-orders' }]);
        tracker.on.select(SavedChartsTableName).responseOnce([]);
        tracker.on
            .select(SavedChartSlugMappingsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid, deleted_at: null }]);
        tracker.on.delete(SavedChartSlugMappingsTableName).responseOnce(1);
        tracker.on
            .insert(SavedChartSlugMappingsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid }]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);

        await model.renameSlug({
            projectUuid,
            savedChartUuid: chartUuid,
            from: 'new-orders',
            to: 'old-orders',
        });

        expect(tracker.history.delete).toHaveLength(1);
        const [aliasInsert] = tracker.history.insert;
        expect(aliasInsert.bindings).toEqual(
            expect.arrayContaining([projectUuid, chartUuid, 'new-orders']),
        );
        const [chartUpdate] = tracker.history.update;
        expect(chartUpdate.bindings).toEqual(
            expect.arrayContaining([
                'old-orders',
                projectUuid,
                chartUuid,
                'new-orders',
            ]),
        );
    });
});

describe('get', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SavedChartModel({
        database,
        lightdashConfig: lightdashConfigMock,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    test('looks up non-UUID chart identifiers by canonical and historical slug', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        tracker.on.select(SavedChartsTableName).responseOnce([]);

        await expect(
            model.get('old-orders', undefined, { projectUuid }),
        ).rejects.toThrow('Saved query not found');

        const [query] = tracker.history.select;
        expect(query.sql).toContain(`"${SavedChartsTableName}"."slug" in`);
        expect(query.sql).toContain(SavedChartSlugMappingsTableName);
        expect(query.sql).toContain('exists');
        expect(
            query.bindings.filter((value) => value === 'old-orders'),
        ).toHaveLength(2);
        expect(query.bindings).toContain(projectUuid);
    });

    test('returns aliases for downloaded chart UUIDs', async () => {
        tracker.on
            .select(SavedChartSlugMappingsTableName)
            .responseOnce([{ slug: 'old-orders' }, { slug: 'older-orders' }]);

        const aliases = await model.getSlugAliasesForUuids(['chart-uuid']);

        expect(aliases).toEqual(['old-orders', 'older-orders']);
        const [query] = tracker.history.select;
        expect(query.sql).toContain(SavedChartSlugMappingsTableName);
        expect(query.bindings).toContain('chart-uuid');
    });
});

describe('convertDbSavedChartAdditionalMetricToAdditionalMetric', () => {
    const dbRow = {
        saved_queries_version_additional_metric_id: 1,
        table: 'orders',
        name: 'total_order_amount_copy',
        type: MetricType.SUM,
        sql: '${TABLE}.amount',
        uuid: 'metric-uuid',
    };

    test('keeps the explore metric a custom metric was cloned from', () => {
        const metric =
            SavedChartModel.convertDbSavedChartAdditionalMetricToAdditionalMetric(
                { ...dbRow, base_metric_name: 'total_order_amount' },
            );

        expect(metric.baseMetricName).toBe('total_order_amount');
        expect(metric.baseDimensionName).toBeUndefined();
    });

    test('omits the source metric when none was recorded', () => {
        const metric =
            SavedChartModel.convertDbSavedChartAdditionalMetricToAdditionalMetric(
                {
                    ...dbRow,
                    base_metric_name: null,
                    base_dimension_name: 'amount',
                },
            );

        expect(metric).not.toHaveProperty('baseMetricName');
        expect(metric.baseDimensionName).toBe('amount');
    });
});

describe('getSimilarityContexts', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SavedChartModel({
        database,
        lightdashConfig: lightdashConfigMock,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    test('loads every chart with one query per version table', async () => {
        const version = (id: number) => ({
            saved_queries_version_id: id,
            explore_name: 'orders',
            filters: {},
            row_limit: 500,
            metric_overrides: null,
            dimension_overrides: null,
            timezone: null,
            parameters: null,
        });
        tracker.on.select(/from "saved_queries" left join/).responseOnce([
            {
                ...version(1),
                saved_query_uuid: 'chart-1',
                name: 'Revenue',
                space_uuid: 'space-1',
            },
            {
                ...version(2),
                saved_query_uuid: 'chart-2',
                name: 'Orders',
                space_uuid: 'space-2',
                parameters: { period: 'last_year' },
            },
        ]);
        tracker.on.select('saved_queries_version_fields').responseOnce([
            {
                saved_queries_version_id: 1,
                name: 'orders_revenue',
                field_type: 'metric',
                order: 1,
            },
            {
                saved_queries_version_id: 1,
                name: 'orders_month',
                field_type: 'dimension',
                order: 0,
            },
            {
                saved_queries_version_id: 2,
                name: 'orders_count',
                field_type: 'metric',
                order: 0,
            },
        ]);
        tracker.on.select('saved_queries_version_sorts').responseOnce([
            {
                saved_queries_version_id: 2,
                field_name: 'orders_count',
                descending: true,
                nulls_first: null,
                pivot_values: null,
            },
        ]);
        tracker.on
            .select('saved_queries_version_table_calculations')
            .responseOnce([]);
        tracker.on
            .select('saved_queries_version_additional_metrics')
            .responseOnce([]);
        tracker.on
            .select('saved_queries_version_custom_sql_dimensions')
            .responseOnce([]);
        tracker.on
            .select('saved_queries_version_custom_dimensions')
            .responseOnce([]);
        tracker.on.select('saved_queries_version_merges').responseOnce([]);

        const contexts = await model.getSimilarityContexts({
            projectUuid: 'project-1',
            uuids: ['chart-1', 'chart-2'],
        });

        expect(tracker.history.select).toHaveLength(8);
        expect(tracker.history.select[0].bindings).toEqual(
            expect.arrayContaining(['chart-1', 'chart-2', 'project-1']),
        );
        expect(contexts).toEqual([
            {
                uuid: 'chart-1',
                name: 'Revenue',
                spaceUuid: 'space-1',
                parameters: undefined,
                merge: null,
                metricQuery: expect.objectContaining({
                    exploreName: 'orders',
                    metrics: ['orders_revenue'],
                    dimensions: ['orders_month'],
                    sorts: [],
                }),
            },
            {
                uuid: 'chart-2',
                name: 'Orders',
                spaceUuid: 'space-2',
                parameters: { period: 'last_year' },
                merge: null,
                metricQuery: expect.objectContaining({
                    metrics: ['orders_count'],
                    dimensions: [],
                    sorts: [
                        {
                            fieldId: 'orders_count',
                            descending: true,
                            nullsFirst: undefined,
                        },
                    ],
                }),
            },
        ]);
    });

    test('skips the version tables when no chart matches', async () => {
        tracker.on.select(/from "saved_queries" left join/).responseOnce([]);
        expect(
            await model.getSimilarityContexts({
                projectUuid: 'project-1',
                uuids: ['missing'],
            }),
        ).toEqual([]);
        expect(tracker.history.select).toHaveLength(1);
    });
});

describe('getLatestVersionSummaries', () => {
    const model = new SavedChartModel({
        database: knex({ client: MockClient, dialect: 'pg' }),
        lightdashConfig: lightdashConfigMock,
    });
    let tracker: Tracker;
    beforeAll(() => {
        tracker = getTracker();
    });
    afterEach(() => {
        tracker.reset();
    });

    test('Should return all chart versions, however old', async () => {
        const dateDaysAgo = (days: number) =>
            new Date(new Date().setDate(new Date().getDate() - days));

        tracker.on.select(SavedChartsTableName).responseOnce([
            {
                ...chartSummary,
                agent_identity: null,
                saved_queries_version_uuid: 'version1',
                created_at: dateDaysAgo(365),
            },
            {
                ...chartSummary,
                agent_identity: null,
                saved_queries_version_uuid: 'version2',
                created_at: dateDaysAgo(30),
            },
            {
                ...chartSummary,
                agent_identity: null,
                saved_queries_version_uuid: 'version3',
                created_at: new Date(),
            },
        ]);

        const response = await model.getLatestVersionSummaries('chart_uuid');
        expect(response).toHaveLength(3);
        const versionIds = response.map((r) => r.versionUuid);

        expect(versionIds).toEqual(['version1', 'version2', 'version3']);
    });

    test('Should return a single version without a windowing fallback', async () => {
        // `responseOnce` only answers the first query; the removed "fetch one
        // extra older version" fallback would issue a second (unmocked) query
        // and throw, so this implicitly guards against that regression.
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ ...chartSummary, agent_identity: null }]);

        const response = await model.getLatestVersionSummaries('chart_uuid');

        expect(response).toHaveLength(1);
        expect(response[0].chartUuid).toEqual(chartSummary.saved_query_uuid);
    });
});

describe('updateMultiple', () => {
    const model = new SavedChartModel({
        database: knex({ client: MockClient, dialect: 'pg' }),
        lightdashConfig: lightdashConfigMock,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    test('requires the destination space to belong to the requested project', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const spaceUuid = '33333333-3333-4333-8333-333333333333';

        tracker.on.select(SpaceTableName).responseOnce([]);

        await expect(
            model.updateMultiple(projectUuid, [
                {
                    uuid: '11111111-1111-4111-8111-111111111111',
                    name: 'Chart name',
                    description: 'Chart description',
                    spaceUuid,
                },
            ]),
        ).rejects.toThrow('Space not found');

        const [spaceQuery] = tracker.history.select;
        expect(spaceQuery.bindings).toContain(projectUuid);
        expect(spaceQuery.bindings).toContain(spaceUuid);
        expect(tracker.history.update).toHaveLength(0);
    });

    test('updates only charts that already belong to the requested project', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const spaceUuid = '33333333-3333-4333-8333-333333333333';
        const chartUuid = '11111111-1111-4111-8111-111111111111';

        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 1 }]);
        tracker.on.update(SavedChartsTableName).responseOnce(0);

        await expect(
            model.updateMultiple(projectUuid, [
                {
                    uuid: chartUuid,
                    name: 'Chart name',
                    description: 'Chart description',
                    spaceUuid,
                },
            ]),
        ).rejects.toThrow('Saved query not found');

        const [updateQuery] = tracker.history.update;
        expect(updateQuery.sql).toContain(
            `"${SavedChartsTableName}"."project_uuid"`,
        );
        expect(updateQuery.sql).toContain(
            `"${SavedChartsTableName}"."space_id" is not null`,
        );
        expect(updateQuery.sql).not.toContain(' in (select ');
        expect(updateQuery.bindings).toContain(chartUuid);
        expect(updateQuery.bindings).toContain(projectUuid);
    });
});

describe('update', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SavedChartModel({
        database,
        lightdashConfig: lightdashConfigMock,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        tracker.reset();
    });

    test('rejects an update when the authorized chart location no longer matches', async () => {
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ project_uuid: 'project-uuid' }]);
        tracker.on.update(SavedChartsTableName).responseOnce(0);
        const getChart = vi
            .spyOn(model, 'get')
            .mockResolvedValue(chartSummary as never);

        await expect(
            model.update(
                'chart-uuid',
                { name: 'Changed name' },
                {
                    projectUuid: 'project-uuid',
                    dashboardUuid: 'authorized-dashboard',
                    spaceUuid: 'authorized-space',
                },
            ),
        ).rejects.toThrow('Chart location changed');
        expect(getChart).not.toHaveBeenCalled();
    });

    test('checks dashboard ownership in the update that acquires the row lock', async () => {
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ project_uuid: 'project-uuid' }]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);
        vi.spyOn(model, 'get').mockResolvedValue(chartSummary as never);

        await model.update(
            'chart-uuid',
            { name: 'Changed name' },
            {
                projectUuid: 'project-uuid',
                dashboardUuid: 'authorized-dashboard',
                spaceUuid: 'authorized-space',
            },
        );

        const [updateQuery] = tracker.history.update;
        expect(updateQuery.sql).toMatch(/"dashboard_uuid" = \$\d+/);
        expect(updateQuery.sql).toContain('"space_id" is null');
        expect(updateQuery.bindings).toContain('authorized-dashboard');
    });

    test('checks the authorized space when updating a standalone chart', async () => {
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ project_uuid: 'project-uuid' }]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);
        vi.spyOn(model, 'get').mockResolvedValue(chartSummary as never);

        await model.update(
            'chart-uuid',
            { name: 'Changed name' },
            {
                projectUuid: 'project-uuid',
                dashboardUuid: null,
                spaceUuid: 'authorized-space',
            },
        );

        const [updateQuery] = tracker.history.update;
        expect(updateQuery.sql).toContain('"dashboard_uuid" is null');
        expect(updateQuery.sql).toContain('"space_id" = (select');
        expect(updateQuery.bindings).toContain('authorized-space');
    });

    test('preserves dashboard linkage on name-only updates while writing the resolved project', async () => {
        const chartUuid = '11111111-1111-4111-8111-111111111111';
        const projectUuid = '22222222-2222-4222-8222-222222222222';

        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ project_uuid: projectUuid }]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);
        vi.spyOn(model, 'get').mockResolvedValue(chartSummary as AnyType);

        await model.update(chartUuid, { name: 'Renamed chart' });

        expect(tracker.history.select).toHaveLength(1);
        const [projectQuery] = tracker.history.select;
        expect(projectQuery.sql).toContain(
            `"${SavedChartsTableName}"."project_uuid"`,
        );
        expect(projectQuery.sql).not.toContain('join "projects"');
        const [updateQuery] = tracker.history.update;
        expect(updateQuery.sql).toContain('"project_uuid"');
        expect(updateQuery.sql).not.toContain('"space_id"');
        expect(updateQuery.sql).not.toContain('"dashboard_uuid"');
        expect(updateQuery.bindings).toContain(projectUuid);
        expect(updateQuery.bindings).toContain(chartUuid);
    });

    test('updates through a supplied transaction without hydrating the chart', async () => {
        const chartUuid = '11111111-1111-4111-8111-111111111111';
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ project_uuid: projectUuid }]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);
        const getSpy = vi.spyOn(model, 'get');

        await model.updateInTransaction(
            chartUuid,
            { name: 'Renamed chart' },
            database as unknown as Knex.Transaction,
        );

        expect(getSpy).not.toHaveBeenCalled();
        expect(tracker.history.update).toHaveLength(1);
    });

    test('rejects moving a chart to a space in another project', async () => {
        const chartUuid = '11111111-1111-4111-8111-111111111111';
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const targetSpaceUuid = '33333333-3333-4333-8333-333333333333';

        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ project_uuid: projectUuid }]);
        tracker.on.select(SpaceTableName).responseOnce([]);

        await expect(
            model.update(chartUuid, {
                name: 'Moved chart',
                spaceUuid: targetSpaceUuid,
            }),
        ).rejects.toThrow('Space not found');

        expect(tracker.history.select[1].bindings).toEqual(
            expect.arrayContaining([targetSpaceUuid, projectUuid]),
        );
        expect(tracker.history.update).toHaveLength(0);
    });
});

describe('moveToSpace', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SavedChartModel({
        database,
        lightdashConfig: lightdashConfigMock,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    test('moves a chart within the requested project and writes project_uuid', async () => {
        const chartUuid = '11111111-1111-4111-8111-111111111111';
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const targetSpaceUuid = '33333333-3333-4333-8333-333333333333';

        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on
            .select(SavedChartsTableName)
            .responseOnce([{ saved_query_uuid: chartUuid }]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);

        await model.moveToSpace({
            projectUuid,
            itemUuid: chartUuid,
            targetSpaceUuid,
        });

        const targetSpaceQuery = tracker.history.select.find((query) =>
            query.sql.includes(`from "${SpaceTableName}"`),
        );
        expect(targetSpaceQuery?.bindings).toContain(targetSpaceUuid);
        expect(targetSpaceQuery?.bindings).toContain(projectUuid);

        const sourceChartQuery = tracker.history.select.find((query) =>
            query.sql.includes(`from "${SavedChartsTableName}"`),
        );
        expect(sourceChartQuery?.sql).toContain(
            `"${SavedChartsTableName}"."project_uuid"`,
        );
        expect(sourceChartQuery?.sql).not.toContain('current_project');
        expect(sourceChartQuery?.bindings).toContain(chartUuid);
        expect(sourceChartQuery?.bindings).toContain(projectUuid);

        const [updateQuery] = tracker.history.update;
        expect(updateQuery.sql).toContain('"project_uuid"');
        expect(updateQuery.bindings).toContain(projectUuid);
        expect(updateQuery.bindings).toContain(7);
        expect(updateQuery.bindings).toContain(chartUuid);
    });

    test('rejects charts outside the requested project before updating', async () => {
        const chartUuid = '11111111-1111-4111-8111-111111111111';
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const targetSpaceUuid = '33333333-3333-4333-8333-333333333333';

        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on.select(SavedChartsTableName).responseOnce([]);

        await expect(
            model.moveToSpace({
                projectUuid,
                itemUuid: chartUuid,
                targetSpaceUuid,
            }),
        ).rejects.toThrow('Saved chart not found');

        const sourceChartQuery = tracker.history.select.find((query) =>
            query.sql.includes(`from "${SavedChartsTableName}"`),
        );
        expect(sourceChartQuery?.bindings).toContain(chartUuid);
        expect(sourceChartQuery?.bindings).toContain(projectUuid);
        expect(tracker.history.update).toHaveLength(0);
    });
});

describe('findChartsForValidation', () => {
    const makeValidationChart = (
        uuid: string,
        dashboardUuid: string | null,
    ) => ({
        uuid,
        dashboardUuid,
        customMetricsFilters: [],
        pivotDimensions: [],
    });
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SavedChartModel({
        database,
        lightdashConfig: lightdashConfigMock,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    test('resolves project ownership once before joining latest chart versions', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        tracker.on.select(({ sql }) => sql.length > 0).response([]);

        await model.findChartsForValidation(projectUuid);

        const [query] = tracker.history.select;
        expect(query.bindings).toContain(projectUuid);
        expect(query.sql).not.toContain('union all');
        expect(query.sql.match(/spaces/g)).toHaveLength(1);
        expect(query.sql.match(/dashboards/g)).toHaveLength(1);
        expect(query.sql).toContain('"sq"."project_uuid"');
    });

    test('loads only charts on the given explores', async () => {
        tracker.on.select(({ sql }) => sql.length > 0).response([]);

        await model.findChartsForValidation('project', undefined, ['orders']);

        const [query] = tracker.history.select;
        expect(query.sql).toContain(
            '"saved_queries_versions"."explore_name" in',
        );
        expect(query.bindings).toContain('orders');
    });

    test('excludes dashboard charts without tiles', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const dashboardUuid = '33333333-3333-4333-8333-333333333333';
        const tiledChartUuid = '44444444-4444-4444-8444-444444444444';
        const orphanChartUuid = '55555555-5555-4555-8555-555555555555';
        const spaceChartUuid = '66666666-6666-4666-8666-666666666666';
        tracker.on
            .select(({ sql }) => sql.includes('chart_last_version_cte'))
            .responseOnce([
                makeValidationChart(tiledChartUuid, dashboardUuid),
                makeValidationChart(orphanChartUuid, dashboardUuid),
                makeValidationChart(spaceChartUuid, null),
            ]);
        tracker.on
            .select(({ sql }) => sql.includes(DashboardTileChartTableName))
            .responseOnce([{ saved_query_uuid: orphanChartUuid }]);

        const charts = await model.findChartsForValidation(projectUuid);

        expect(charts.map(({ uuid }) => uuid)).toEqual([
            tiledChartUuid,
            spaceChartUuid,
        ]);
    });

    test('lists the merged fields of a chart with a merge', async () => {
        const mergedChartUuid = '44444444-4444-4444-8444-444444444444';
        const plainChartUuid = '55555555-5555-4555-8555-555555555555';
        const fields = {
            tableName: 'orders',
            dimensions: ['orders_order_date'],
            metrics: ['orders_total'],
            tableCalculations: [],
            customMetrics: [],
            customBinDimensions: [],
            customSqlDimensions: [],
        };
        tracker.on
            .select(({ sql }) => sql.includes('chart_last_version_cte'))
            .responseOnce([
                {
                    ...makeValidationChart(mergedChartUuid, null),
                    ...fields,
                    mergeSchemaVersion: 3,
                    merge: {
                        queries: {
                            payments: {
                                explore: 'payments',
                                dimensions: ['payments_date'],
                                metrics: ['payments_amount'],
                            },
                        },
                        join: 'full',
                        keys: { orders_order_date: ['payments.payments_date'] },
                        limit: 500,
                    },
                },
                {
                    ...makeValidationChart(plainChartUuid, null),
                    ...fields,
                    mergeSchemaVersion: null,
                    merge: null,
                },
            ]);

        const charts = await model.findChartsForValidation(
            '22222222-2222-4222-8222-222222222222',
        );

        expect(tracker.history.select[0].sql).toContain(
            'left join "saved_queries_version_merges"',
        );
        expect(charts.map(({ mergedFields }) => mergedFields)).toEqual([
            [
                {
                    fieldId: 'merge_orders_order_date',
                    sources: [
                        {
                            exploreName: 'orders',
                            fieldId: 'orders_order_date',
                            kind: 'dimension',
                        },
                        {
                            exploreName: 'payments',
                            fieldId: 'payments_date',
                            kind: 'dimension',
                        },
                    ],
                },
                {
                    fieldId: 'orders_orders_total',
                    sources: [
                        {
                            exploreName: 'orders',
                            fieldId: 'orders_total',
                            kind: 'metric',
                        },
                    ],
                },
                {
                    fieldId: 'payments_payments_amount',
                    sources: [
                        {
                            exploreName: 'payments',
                            fieldId: 'payments_amount',
                            kind: 'metric',
                        },
                    ],
                },
            ],
            [],
        ]);
        expect(charts[0]).not.toHaveProperty('merge');
    });

    test('skips tile lookups for space-only charts', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const chartUuids = [
            '44444444-4444-4444-8444-444444444444',
            '55555555-5555-4555-8555-555555555555',
        ];
        tracker.on
            .select(({ sql }) => sql.includes('chart_last_version_cte'))
            .responseOnce(
                chartUuids.map((chartUuid) =>
                    makeValidationChart(chartUuid, null),
                ),
            );

        const charts = await model.findChartsForValidation(projectUuid);

        expect(charts.map(({ uuid }) => uuid)).toEqual(chartUuids);
        expect(tracker.history.select).toHaveLength(1);
    });

    test('keeps validation queries within the PostgreSQL bind parameter limit', async () => {
        const projectUuid = '22222222-2222-4222-8222-222222222222';
        const uniqueDashboardCount = 32_768;
        const savedCharts = Array.from({ length: 65_536 }, (_, index) => {
            const dashboardIndex = index % uniqueDashboardCount;
            return makeValidationChart(
                `chart-${index}`,
                index === 0
                    ? null
                    : `33333333-3333-4333-8333-${dashboardIndex
                          .toString(16)
                          .padStart(12, '0')}`,
            );
        });
        tracker.on
            .select(({ sql }) => sql.includes('chart_last_version_cte'))
            .responseOnce(savedCharts);
        tracker.on
            .select(({ sql }) => sql.includes(DashboardTileChartTableName))
            .responseOnce([]);

        await model.findChartsForValidation(projectUuid);

        expect(tracker.history.select).toHaveLength(2);
        expect(
            Math.max(
                ...tracker.history.select.map(
                    ({ bindings }) => bindings.length,
                ),
            ),
        ).toBeLessThanOrEqual(65_535);

        // the dashboard UUIDs must be bound as deduplicated arrays, not
        // expanded IN lists — one parameter per predicate regardless of size
        const orphanQuery = tracker.history.select.find(({ sql }) =>
            sql.includes(DashboardTileChartTableName),
        );
        expect(orphanQuery?.bindings).toHaveLength(2);
        orphanQuery?.bindings.forEach((binding) => {
            expect(Array.isArray(binding)).toBe(true);
            expect(binding).toHaveLength(uniqueDashboardCount);
        });
    });
});

describe('delete lifecycle mutations', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SavedChartModel({
        database,
        lightdashConfig: lightdashConfigMock,
    });
    const chartUuid = '11111111-1111-4111-8111-111111111111';
    const projectUuid = '22222222-2222-4222-8222-222222222222';
    const userUuid = '33333333-3333-4333-8333-333333333333';
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        tracker.reset();
    });

    test('permanentDelete fails with NotFoundError and skips cleanup if the delete matches zero rows', async () => {
        vi.spyOn(model, 'get').mockResolvedValue({
            ...chartSummary,
            uuid: chartUuid,
            projectUuid,
        } as never);
        tracker.on.delete(SavedChartsTableName).responseOnce(0);

        await expect(
            model.permanentDelete(chartUuid, {
                projectUuid,
                deleted: true,
            }),
        ).rejects.toThrow(NotFoundError);
        expect(tracker.history.update).toHaveLength(0);
    });

    test('softDelete fails with NotFoundError and skips cleanup if the update matches zero rows', async () => {
        vi.spyOn(model, 'get').mockResolvedValue({
            ...chartSummary,
            uuid: chartUuid,
            projectUuid,
        } as never);
        tracker.on.update(SavedChartsTableName).responseOnce(0);

        await expect(
            model.softDelete(chartUuid, userUuid, { projectUuid }),
        ).rejects.toThrow(NotFoundError);
        expect(tracker.history.update).toHaveLength(1);
    });

    test('permanentDelete, softDelete, and restore reject non-uuid slugs without mutating', async () => {
        await expect(
            model.permanentDelete('not-a-uuid-slug', {
                projectUuid,
                deleted: true,
            }),
        ).rejects.toThrow(NotFoundError);
        await expect(
            model.softDelete('not-a-uuid-slug', userUuid, { projectUuid }),
        ).rejects.toThrow(NotFoundError);
        await expect(
            model.restore('not-a-uuid-slug', { projectUuid }),
        ).rejects.toThrow(NotFoundError);

        expect(tracker.history.select).toHaveLength(0);
        expect(tracker.history.delete).toHaveLength(0);
        expect(tracker.history.update).toHaveLength(0);
    });
});
