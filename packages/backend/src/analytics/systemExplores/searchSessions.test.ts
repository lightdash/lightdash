/* eslint-disable no-await-in-loop -- One native DuckDB connection. */
import { DuckDBInstance } from '@duckdb/node-api';
import { WarehouseTypes } from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { createAnalyticsExplores } from '../../services/ProjectService/analyticsProject/createAnalyticsExplores';
import { MetricQueryBuilder } from '../../utils/QueryBuilder/MetricQueryBuilder';
import { searchEventsColumns } from '../eventStream/searchEventsStream';
import { usageDimensionSchemas } from '../eventStream/usageDimensions';

const compile = (dimensions: string[], metrics: string[]) =>
    new MetricQueryBuilder({
        explore: createAnalyticsExplores().find(
            (e) => e.name === 'search_sessions',
        )!,
        compiledMetricQuery: {
            exploreName: 'search_sessions',
            dimensions,
            metrics: metrics.map((m) => `search_sessions_${m}`),
            filters: {},
            sorts: [
                {
                    fieldId: `search_sessions_${metrics[0]}`,
                    descending: true,
                },
            ],
            limit: 500,
            tableCalculations: [],
            compiledTableCalculations: [],
            compiledAdditionalMetrics: [],
            compiledCustomDimensions: [],
        },
        warehouseSqlBuilder: warehouseSqlBuilderFromType(WarehouseTypes.DUCKDB),
        intrinsicUserAttributes: {},
        parameterDefinitions: {},
        timezone: 'UTC',
    }).compileQuery().query;

describe('search_sessions explore', () => {
    it('collapses refinements per session, detects whether a result was opened, and groups abandoned searches by normalized query and project', async () => {
        const instance = await DuckDBInstance.create(':memory:', {
            threads: '1',
            memory_limit: '128MB',
        });
        const db = await instance.connect();
        try {
            for (const [table, columns] of [
                ['search_events', searchEventsColumns],
                ['lightdash_users', usageDimensionSchemas.users],
                ['lightdash_projects', usageDimensionSchemas.projects],
            ] as const) {
                await db.run(
                    `CREATE TABLE ${table} (${columns.map(({ name, type }) => `"${name}" ${type}`).join(', ')})`,
                );
            }

            await db.run(`INSERT INTO lightdash_projects (org_id, project_id, name) VALUES
                ('org', 'proj-1', 'Jaffle Shop'),
                ('org', 'proj-2', 'Marketing')`);
            await db.run(`INSERT INTO lightdash_users (org_id, user_id, name, email, is_active) VALUES
                ('org', 'u-1', 'Ada Lovelace', 'ada@example.com', true),
                ('org', 'u-2', 'Grace Hopper', 'grace@example.com', true)`);

            await db.run(`INSERT INTO search_events (event_name, org_id, user_id, event_ts, schema_version, project_id, search_session_id, normalized_query, source, result_count, result_type, result_id) VALUES
                -- Session 1: refined 'rev' -> 'revenue', saw 3 results, left without opening anything
                ('project.search', 'org', 'u-1', '2026-12-01 10:00:00', 1, 'proj-1', 's-1', 'rev', 'omnibar', 5, NULL, NULL),
                ('project.search', 'org', 'u-1', '2026-12-01 10:00:02', 1, 'proj-1', 's-1', 'revenue', 'omnibar', 3, NULL, NULL),
                -- Session 2: different user searched 'revenue', 0 results, abandoned
                ('project.search', 'org', 'u-2', '2026-12-01 11:00:00', 1, 'proj-1', 's-2', 'revenue', 'omnibar', 0, NULL, NULL),
                -- Session 3: searched 'revenue', opened a chart (even on the next UTC day)
                ('project.search', 'org', 'u-1', '2026-12-01 23:59:55', 1, 'proj-1', 's-3', 'revenue', 'omnibar', 2, NULL, NULL),
                ('search.result_opened', 'org', 'u-1', '2026-12-02 00:00:03', 1, 'proj-1', 's-3', 'revenue', 'omnibar', NULL, 'saved_chart', 'c-1'),
                -- Session 4: another project, zero results, abandoned
                ('project.search', 'org', 'u-1', '2026-12-02 09:00:00', 1, 'proj-2', 's-4', 'cac payback', 'ai_search_box', 0, NULL, NULL),
                -- Blank query should be ignored
                ('project.search', 'org', 'u-1', '2026-12-02 09:05:00', 1, 'proj-1', 's-blank', '   ', 'omnibar', 0, NULL, NULL)`);

            const groupedQuery = compile(
                [
                    'search_sessions_normalized_query',
                    'search_sessions_project_name',
                ],
                [
                    'abandoned_searches',
                    'total_searches',
                    'opened_searches',
                    'zero_result_abandoned_searches',
                    'distinct_abandoned_searchers',
                    'abandonment_rate',
                ],
            );
            const rows = (
                await db.runAndReadAll(groupedQuery)
            ).getRowObjectsJson();

            expect(rows).toEqual([
                {
                    search_sessions_normalized_query: 'revenue',
                    search_sessions_project_name: 'Jaffle Shop',
                    search_sessions_abandoned_searches: '2',
                    search_sessions_total_searches: '3',
                    search_sessions_opened_searches: '1',
                    search_sessions_zero_result_abandoned_searches: '1',
                    search_sessions_distinct_abandoned_searchers: '2',
                    search_sessions_abandonment_rate: expect.closeTo(2 / 3, 4),
                },
                {
                    search_sessions_normalized_query: 'cac payback',
                    search_sessions_project_name: 'Marketing',
                    search_sessions_abandoned_searches: '1',
                    search_sessions_total_searches: '1',
                    search_sessions_opened_searches: '0',
                    search_sessions_zero_result_abandoned_searches: '1',
                    search_sessions_distinct_abandoned_searchers: '1',
                    search_sessions_abandonment_rate: 1,
                },
            ]);
        } finally {
            db.closeSync();
            instance.closeSync();
        }
    });
});
