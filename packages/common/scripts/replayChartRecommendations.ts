/**
 * Replay saved charts through the chart type recommender.
 *
 * Export the first saved version of each chart from the app database:
 *
 * ```sql
 * WITH first_versions AS (
 *     SELECT DISTINCT ON (sq.saved_query_uuid)
 *         sq.saved_query_uuid,
 *         v.created_at,
 *         v.saved_queries_version_id,
 *         v.chart_type,
 *         v.chart_config
 *     FROM saved_queries sq
 *     JOIN saved_queries_versions v
 *         ON v.saved_query_id = sq.saved_query_id
 *     WHERE sq.deleted_at IS NULL
 *     ORDER BY sq.saved_query_uuid, v.created_at ASC, v.saved_queries_version_id ASC
 * )
 * SELECT json_build_object(
 *     'saved_query_uuid', fv.saved_query_uuid,
 *     'created_at', fv.created_at,
 *     'chart_type', fv.chart_type,
 *     'chart_config', fv.chart_config,
 *     'fields', COALESCE(fields.fields, '[]'::jsonb)
 * )
 * FROM first_versions fv
 * LEFT JOIN LATERAL (
 *     SELECT jsonb_agg(field ORDER BY field_order) AS fields
 *     FROM (
 *         SELECT
 *             f."order" AS field_order,
 *             jsonb_build_object(
 *                 'name', f.name,
 *                 'field_type', f.field_type,
 *                 'dimension_type', csd.dimension_type,
 *                 'label', f.name
 *             ) AS field
 *         FROM saved_queries_version_fields f
 *         LEFT JOIN saved_queries_version_custom_sql_dimensions csd
 *             ON csd.saved_queries_version_id = f.saved_queries_version_id
 *             AND csd.id = f.name
 *         LEFT JOIN saved_queries_version_custom_dimensions cd
 *             ON cd.saved_queries_version_id = f.saved_queries_version_id
 *             AND cd.id = f.name
 *         WHERE f.saved_queries_version_id = fv.saved_queries_version_id
 *         UNION ALL
 *         SELECT
 *             100000 + tc."order",
 *             jsonb_build_object(
 *                 'name', tc.name,
 *                 'field_type', 'metric',
 *                 'dimension_type', NULL,
 *                 'label', tc.display_name
 *             )
 *         FROM saved_queries_version_table_calculations tc
 *         WHERE tc.saved_queries_version_id = fv.saved_queries_version_id
 *     ) selected
 * ) fields ON true;
 * ```
 *
 * `dimension_type` is stored only for custom SQL dimensions. Other dimensions
 * are null and this replay treats them as strings. Bin dimensions are not
 * given a warehouse type; pass `"dimension_type": "custom"` in the JSON when
 * you know the field is a custom dimension. Result rows are not stored, so a
 * result is flagged when the recommendation can change with a row count or
 * with region-code values.
 *
 * Write one JSON object per line, then run:
 *
 * ```
 * psql "$DATABASE_URL" -t -A -c "<query>" > charts.ndjson
 * pnpm -F common exec tsx scripts/replayChartRecommendations.ts charts.ndjson
 * ```
 */
import { readFileSync } from 'node:fs';
import {
    parseReplayExport,
    replaySavedCharts,
} from '../src/visualizations/replayChartRecommendations';

const path = process.argv[2];
if (!path) {
    console.error(
        'Usage: pnpm -F common exec tsx scripts/replayChartRecommendations.ts <export.ndjson>',
    );
    process.exit(1);
}

const { results, summary } = replaySavedCharts(
    parseReplayExport(readFileSync(path, 'utf8')),
);
for (const result of results) {
    console.log(JSON.stringify(result));
}
const percent = (rate: number) => `${Math.round(rate * 1000) / 10}%`;
console.log(
    [
        `charts: ${summary.charts}`,
        `overall match rate: ${percent(summary.matchRate)} (${summary.matches}/${summary.charts})`,
        `match rate excluding flagged rows: ${percent(summary.unflaggedMatchRate)} (${summary.unflaggedMatches}/${summary.unflaggedCharts})`,
        `share saved as Table: ${percent(summary.savedAsTableShare)} (${summary.savedAsTable}/${summary.charts})`,
    ].join('\n'),
);
