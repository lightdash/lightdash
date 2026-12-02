import {
    DefaultSupportedDbtVersion,
    ProjectType,
    QueryExecutionContext,
    QueryHistoryStatus,
} from '@lightdash/common';
import { queryHistoryExploreNameSql } from '../../../../database/entities/queryHistory';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../../testing/migratedDatabase';
import { ManagedAgentModel } from '../../../models/ManagedAgentModel';

// The raw-history queries the summary replaced, kept to check ranking parity
const legacyCandidateExploresSql = `
WITH params AS (
  SELECT
    now() - make_interval(days => ?) AS window_start,
    ?::int AS min_queries
),
runs AS (
  SELECT
    ${queryHistoryExploreNameSql('qh')} AS explore_name,
    qh.warehouse_execution_time_ms AS execution_ms,
    qh.pre_aggregate_compiled_sql IS NOT NULL AS preagg_hit,
    qh.created_by_user_uuid,
    qh.context
  FROM query_history qh
    CROSS JOIN params
  WHERE qh.project_uuid = ?
    AND qh.created_at >= params.window_start
    AND qh.status = 'ready'
    AND qh.error IS NULL
    AND ${queryHistoryExploreNameSql('qh')} IS NOT NULL
    AND qh.warehouse_execution_time_ms > 0
)
SELECT
  r.explore_name,
  COUNT(*) AS query_count,
  COUNT(DISTINCT r.created_by_user_uuid) AS distinct_users,
  SUM(r.execution_ms) AS total_execution_ms,
  ROUND(AVG(r.execution_ms)) AS avg_execution_ms,
  ROUND(percentile_cont(0.95) WITHIN GROUP (ORDER BY r.execution_ms)::numeric) AS p95_execution_ms,
  COUNT(*) FILTER (WHERE r.preagg_hit) AS preagg_hit_count,
  (
    SELECT jsonb_object_agg(c.context, c.context_count)
    FROM (
      SELECT context, COUNT(*) AS context_count
      FROM runs r2
      WHERE r2.explore_name = r.explore_name
      GROUP BY context
    ) c
  ) AS context_counts
FROM runs r
  CROSS JOIN params
GROUP BY r.explore_name, params.min_queries
HAVING COUNT(*) FILTER (WHERE NOT r.preagg_hit) >= params.min_queries
ORDER BY SUM(r.execution_ms) DESC
LIMIT ?;
`;

const legacyQueryShapesSql = `
WITH params AS (
  SELECT now() - make_interval(days => ?) AS window_start
),
shapes AS (
  SELECT
    qh.metric_query->>'exploreName' AS explore_name,
    (
      SELECT COALESCE(jsonb_agg(d ORDER BY d), '[]'::jsonb)
      FROM jsonb_array_elements_text(qh.metric_query->'dimensions') d
    ) AS dimension_field_ids,
    (
      SELECT COALESCE(jsonb_agg(m ORDER BY m), '[]'::jsonb)
      FROM jsonb_array_elements_text(qh.metric_query->'metrics') m
    ) AS metric_field_ids,
    (
      COALESCE(jsonb_array_length(qh.metric_query->'tableCalculations'), 0) > 0
      OR COALESCE(jsonb_array_length(qh.metric_query->'additionalMetrics'), 0) > 0
      OR COALESCE(jsonb_array_length(qh.metric_query->'customDimensions'), 0) > 0
    ) AS has_custom_fields,
    jsonb_path_query_array(
      COALESCE(qh.metric_query->'filters', '{}'::jsonb), '$.**.fieldId'
    ) AS filter_field_ids,
    qh.warehouse_execution_time_ms AS execution_ms
  FROM query_history qh
    CROSS JOIN params
  WHERE qh.project_uuid = ?
    AND qh.created_at >= params.window_start
    AND qh.status = 'ready'
    AND qh.error IS NULL
    AND qh.metric_query->>'exploreName' = ANY(string_to_array(?, ','))
    AND qh.warehouse_execution_time_ms > 0
    AND qh.pre_aggregate_compiled_sql IS NULL
),
grouped AS (
  SELECT
    explore_name,
    dimension_field_ids,
    metric_field_ids,
    has_custom_fields,
    jsonb_agg(DISTINCT filter_field_ids) AS filter_field_id_sets,
    COUNT(*) AS query_count,
    ROUND(AVG(execution_ms)) AS avg_execution_ms,
    SUM(execution_ms) AS total_execution_ms,
    ROW_NUMBER() OVER (
      PARTITION BY explore_name
      ORDER BY COUNT(*) DESC, SUM(execution_ms) DESC
    ) AS shape_rank
  FROM shapes
  GROUP BY explore_name, dimension_field_ids, metric_field_ids, has_custom_fields
)
SELECT
  explore_name,
  dimension_field_ids,
  metric_field_ids,
  has_custom_fields,
  filter_field_id_sets,
  query_count,
  avg_execution_ms,
  total_execution_ms
FROM grouped
WHERE shape_rank <= ?
ORDER BY explore_name, query_count DESC;
`;

const DAY_MS = 24 * 60 * 60 * 1000;
const utcDay = (daysAgo: number) =>
    new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10);

// Deterministic so a failing ranking can be replayed
const random = (() => {
    let seed = 42;
    return () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
    };
})();
const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)];
const randomPreAggregateSql = () => (random() < 0.15 ? 'SELECT 1' : null);

const explores = ['orders', 'customers', 'payments', 'events', 'returns'];
const exploreWeights = [0.35, 0.25, 0.2, 0.15, 0.05];
const contexts = [
    QueryExecutionContext.DASHBOARD,
    QueryExecutionContext.EXPLORE,
    QueryExecutionContext.CHART,
    QueryExecutionContext.SCHEDULED_DELIVERY,
];

const pickExplore = () => {
    const roll = random();
    let acc = 0;
    return (
        explores.find((_, i) => {
            acc += exploreWeights[i];
            return roll < acc;
        }) ?? explores[0]
    );
};

const randomMetricQuery = (exploreName: string) => {
    const dimensions = pick([
        [`${exploreName}_date_day`],
        [`${exploreName}_status`, `${exploreName}_date_month`],
        [`${exploreName}_date_month`, `${exploreName}_status`],
        [`${exploreName}_region`],
        [],
    ]);
    const metrics = pick([
        [`${exploreName}_total`],
        [`${exploreName}_count`, `${exploreName}_total`],
        [`${exploreName}_total`, `${exploreName}_count`],
        [`${exploreName}_unique_users`],
    ]);
    const filters = pick([
        {},
        {
            dimensions: {
                id: 'root',
                and: [
                    { id: 'a', target: { fieldId: `${exploreName}_status` } },
                ],
            },
        },
        {
            dimensions: {
                id: 'root',
                or: [
                    { id: 'b', target: { fieldId: `${exploreName}_region` } },
                    {
                        id: 'c',
                        and: [
                            {
                                id: 'd',
                                target: { fieldId: `${exploreName}_status` },
                            },
                        ],
                    },
                ],
            },
        },
    ]);
    return {
        exploreName,
        dimensions,
        metrics,
        filters,
        sorts: [],
        limit: 500,
        tableCalculations:
            random() < 0.1 ? [{ name: 'tc', sql: '1', displayName: 'tc' }] : [],
        additionalMetrics: [],
        customDimensions: [],
    };
};

describe('ManagedAgentModel daily query usage summary (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: ManagedAgentModel;
    let projectUuid: string;
    let otherProjectUuid: string;
    let organizationUuid: string;

    const historyRow = (
        index: number,
        overrides: Partial<{
            project_uuid: string;
            created_at: string;
            exploreName: string;
            context: QueryExecutionContext;
            status: QueryHistoryStatus;
            error: string | null;
            warehouse_execution_time_ms: number | null;
            pre_aggregate_compiled_sql: string | null;
        }> = {},
    ) => {
        const exploreName = overrides.exploreName ?? pickExplore();
        return {
            query_uuid: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
            organization_uuid: organizationUuid,
            project_uuid: overrides.project_uuid ?? projectUuid,
            created_at:
                overrides.created_at ??
                `${utcDay(1 + Math.floor(random() * 10))}T${String(
                    Math.floor(random() * 24),
                ).padStart(2, '0')}:15:00Z`,
            context: overrides.context ?? pick(contexts),
            compiled_sql: 'SELECT 1',
            metric_query: randomMetricQuery(exploreName),
            fields: {},
            request_parameters: {},
            status: overrides.status ?? QueryHistoryStatus.READY,
            cache_key: String(index),
            error: overrides.error ?? null,
            warehouse_execution_time_ms:
                overrides.warehouse_execution_time_ms === undefined
                    ? 1 + Math.floor(random() * 5000)
                    : overrides.warehouse_execution_time_ms,
            pre_aggregate_compiled_sql:
                overrides.pre_aggregate_compiled_sql === undefined
                    ? randomPreAggregateSql()
                    : overrides.pre_aggregate_compiled_sql,
        };
    };

    const summarizeAllDays = async () => {
        const days = await model.getQueryUsageDaysToSummarize(31);
        for (const day of days) {
            // eslint-disable-next-line no-await-in-loop
            await model.writeQueryUsageDailySummary(day);
        }
    };

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 2 });
        model = new ManagedAgentModel({ database: migrated.database });
        const [organization] = await migrated
            .database('organizations')
            .insert({ organization_name: 'Usage summary org' })
            .returning(['organization_id', 'organization_uuid']);
        organizationUuid = organization.organization_uuid;
        const projects = await migrated
            .database('projects')
            .insert(
                ['Busy project', 'Other project'].map((name) => ({
                    name,
                    organization_id: organization.organization_id,
                    project_type: ProjectType.DEFAULT,
                    dbt_connection: null,
                    dbt_connection_type: null,
                    copied_from_project_uuid: null,
                    dbt_version: DefaultSupportedDbtVersion,
                    organization_warehouse_credentials_uuid: null,
                    created_by_user_uuid: null,
                })),
            )
            .returning('project_uuid');
        projectUuid = projects[0].project_uuid;
        otherProjectUuid = projects[1].project_uuid;

        const rows = [
            ...Array.from({ length: 1500 }, (_, i) => historyRow(i)),
            // Excluded from both: failed, errored, cache hit, other project, today
            historyRow(5000, { status: QueryHistoryStatus.ERROR }),
            historyRow(5001, { error: 'boom' }),
            historyRow(5002, { warehouse_execution_time_ms: 0 }),
            historyRow(5003, { warehouse_execution_time_ms: null }),
            historyRow(5004, {
                project_uuid: otherProjectUuid,
                warehouse_execution_time_ms: 99_999_999,
            }),
        ];
        await migrated.database.batchInsert('query_history', rows, 500);
    });

    afterAll(async () => migrated?.destroy());

    test('writes a day once, even when writers overlap, and reports only unwritten days', async () => {
        const day = utcDay(3);
        const pending = await model.getQueryUsageDaysToSummarize(31);
        expect(pending).toHaveLength(31);
        expect(pending[pending.length - 1]).toBe(utcDay(1));
        expect(pending).not.toContain(utcDay(0));

        const readDay = () =>
            migrated
                .database('managed_agent_query_usage_daily')
                .where('day', day)
                .orderBy(['project_uuid', 'explore_name', 'query_count'])
                .select('*');

        const overlapping = await Promise.all([
            model.writeQueryUsageDailySummary(day),
            model.writeQueryUsageDailySummary(day),
        ]);
        const written = await readDay();
        const rerun = await model.writeQueryUsageDailySummary(day);

        expect(written.length).toBeGreaterThan(0);
        expect([...overlapping].sort((a, b) => a - b)).toEqual([
            0,
            written.length,
        ]);
        expect(rerun).toBe(0);
        expect(await readDay()).toEqual(written);
        expect(await model.getQueryUsageDaysToSummarize(31)).not.toContain(day);
    });

    test('get_preagg_candidates reads match the raw-history ranking without touching query_history', async () => {
        await summarizeAllDays();

        const statements: string[] = [];
        const record = (query: { sql: string }) => statements.push(query.sql);
        migrated.database.on('query', record);
        let candidates: Awaited<
            ReturnType<ManagedAgentModel['getPreAggCandidateExplores']>
        >;
        let shapes: Awaited<
            ReturnType<ManagedAgentModel['getPreAggQueryShapes']>
        >;
        try {
            candidates = await model.getPreAggCandidateExplores(
                projectUuid,
                30,
                10,
                10,
            );
            shapes = await model.getPreAggQueryShapes(
                projectUuid,
                candidates.map((c) => c.exploreName),
                30,
                10,
            );
            await model.getPreAggMissStats(projectUuid, 30);
            expect(await model.getSummarizedQueryUsageDayCount(30)).toBe(30);
        } finally {
            migrated.database.off('query', record);
        }
        expect(statements).toHaveLength(4);
        statements.forEach((sql) => expect(sql).not.toContain('query_history'));

        const legacyCandidates = (
            await migrated.database.raw<{
                rows: Array<Record<string, unknown>>;
            }>(legacyCandidateExploresSql, [30, 10, projectUuid, 10])
        ).rows.map((r) => ({
            exploreName: r.explore_name,
            queryCount: Number(r.query_count),
            totalExecutionMs: Number(r.total_execution_ms),
            avgExecutionMs: Number(r.avg_execution_ms),
            preAggHitCount: Number(r.preagg_hit_count),
            contextCounts: r.context_counts,
        }));
        expect(candidates.length).toBeGreaterThan(3);
        expect(candidates).toEqual(legacyCandidates);

        const legacyShapes = (
            await migrated.database.raw<{
                rows: Array<{
                    explore_name: string;
                    dimension_field_ids: string[];
                    metric_field_ids: string[];
                    filter_field_id_sets: string[][];
                    has_custom_fields: boolean;
                    query_count: string;
                    avg_execution_ms: string;
                    total_execution_ms: string;
                }>;
            }>(legacyQueryShapesSql, [
                30,
                projectUuid,
                candidates.map((c) => c.exploreName).join(','),
                10,
            ])
        ).rows.map((r) => ({
            exploreName: r.explore_name,
            dimensionFieldIds: r.dimension_field_ids,
            metricFieldIds: r.metric_field_ids,
            filterFieldIds: Array.from(
                new Set(r.filter_field_id_sets.flat()),
            ).sort(),
            hasCustomFields: r.has_custom_fields,
            queryCount: Number(r.query_count),
            avgExecutionMs: Number(r.avg_execution_ms),
            totalExecutionMs: Number(r.total_execution_ms),
        }));
        expect(
            shapes.map((s) => ({
                ...s,
                filterFieldIds: [...s.filterFieldIds].sort(),
            })),
        ).toEqual(legacyShapes);
    });

    // One of the two zones is always on a different date than UTC
    test.each(['Etc/GMT+12', 'Etc/GMT-14'])(
        'summarises days in the session time zone query_history is written in (%s)',
        async (timeZone) => {
            const trx = await migrated.database.transaction();
            try {
                await trx.raw(`SET LOCAL TIME ZONE '${timeZone}'`);
                await trx('managed_agent_query_usage_summarized_days').delete();
                const { rows } = await trx.raw<{
                    rows: Array<{ yesterday: string }>;
                }>(
                    `SELECT to_char(CURRENT_DATE - 1, 'YYYY-MM-DD') AS yesterday`,
                );

                expect(
                    await new ManagedAgentModel({
                        database: trx,
                    }).getQueryUsageDaysToSummarize(1),
                ).toEqual([rows[0].yesterday]);
            } finally {
                await trx.rollback();
            }
        },
    );

    test('deletes summary days past retention with their rows', async () => {
        const oldDay = utcDay(40);
        await migrated
            .database('managed_agent_query_usage_summarized_days')
            .insert({
                day: oldDay,
            });
        await migrated.database('managed_agent_query_usage_daily').insert({
            project_uuid: projectUuid,
            day: oldDay,
            explore_name: 'orders',
            dimension_field_ids: [],
            metric_field_ids: [],
            has_custom_fields: false,
            miss_filter_field_ids: [],
            query_count: 1,
            preagg_hit_count: 0,
            total_execution_ms: 1,
            preagg_miss_execution_ms: 1,
            context_counts: { exploreView: 1 },
        });
        const kept = await migrated
            .database('managed_agent_query_usage_daily')
            .where('day', '>=', utcDay(32))
            .count<{ count: string }[]>({ count: '*' });

        expect(await model.deleteQueryUsageDaysOlderThan(32)).toBe(1);
        expect(
            await migrated
                .database('managed_agent_query_usage_summarized_days')
                .whereRaw('day = ?::date', [oldDay]),
        ).toHaveLength(0);
        const remaining = await migrated
            .database('managed_agent_query_usage_daily')
            .count<{ count: string }[]>({ count: '*' });
        expect(remaining[0].count).toBe(kept[0].count);
    });
});
