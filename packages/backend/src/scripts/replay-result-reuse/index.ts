import { type ItemsMap, type MetricQuery } from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { normalizeQuery } from './classify';
import {
    ResultReuseReplay,
    type ReplayRow,
    type ReplaySummary,
} from './replay';

const USAGE = `Usage: pnpm -F backend replay-result-reuse (--organization <uuid> | --project <uuid>) [options]

Replays query_history and reports how many warehouse queries an earlier result could have served.
Read-only. Point the PG connection variables at a replica.

  --days <n>          days of history to replay (default 30)
  --window-hours <n>  how long a result with no recorded expiry stays reusable (default 24)
  --examples <n>      example query pairs kept per outcome (default 5)
  --out <path>        also write the full summary as JSON`;

const DAY_MS = 24 * 60 * 60 * 1000;
const SQL_QUERY_EXPLORE_NAME = 'sql_query_explorer';

type HistoryRow = {
    query_uuid: string;
    created_at: Date;
    project_uuid: string;
    created_by_user_uuid: string | null;
    context: string;
    cache_key: string;
    cache_generation: number;
    metric_query: MetricQuery;
    fields: ItemsMap;
    used_parameters: unknown;
    date_zoom: unknown;
    is_pivoted: boolean;
    total_row_count: string | number | null;
    has_results: boolean;
    results_expires_at: Date | null;
    cache_invalidated_at: Date | null;
    is_cache_hit: boolean;
    is_pre_aggregate: boolean;
    warehouse_ms: string | number;
    bytes_billed: string | number;
};

type Scope = { column: 'organization_uuid' | 'project_uuid'; uuid: string };

const HISTORY_SQL = (scope: Scope) => `
    SELECT
        qh.query_uuid,
        qh.created_at,
        qh.project_uuid,
        qh.created_by_user_uuid,
        qh.context,
        qh.cache_key,
        qh.cache_generation,
        qh.metric_query,
        qh.fields,
        qh.used_parameters,
        qh.request_parameters->'dateZoom' AS date_zoom,
        qh.pivot_configuration IS NOT NULL AS is_pivoted,
        qh.total_row_count,
        qh.results_file_name IS NOT NULL AS has_results,
        qh.results_expires_at,
        qh.cache_invalidated_at,
        COALESCE(qh.results_created_at < qh.created_at, false) AS is_cache_hit,
        (qh.pre_aggregate_compiled_sql IS NOT NULL
            AND qh.pre_aggregate_fallback_reason IS NULL) AS is_pre_aggregate,
        COALESCE(qh.warehouse_execution_time_ms, 0) AS warehouse_ms,
        COALESCE(
            qh.warehouse_bytes_billed,
            (qh.warehouse_execution_stats->>'bytesBilled')::float8,
            0
        ) AS bytes_billed
    FROM query_history qh
    WHERE qh.${scope.column} = ?
      AND (qh.created_at, qh.query_uuid) > (?, ?::uuid)
      AND qh.created_at < ?
      AND qh.status = 'ready'
      AND qh.project_uuid IS NOT NULL
      AND qh.context <> 'preAggregateMaterialization'
      AND COALESCE(qh.metric_query_explore_name, qh.metric_query->>'exploreName') <> '${SQL_QUERY_EXPLORE_NAME}'
    ORDER BY qh.created_at, qh.query_uuid
    LIMIT ?`;

const toReplayRow = (row: HistoryRow): ReplayRow | null => {
    const query = normalizeQuery({
        metricQuery: row.metric_query,
        fields: row.fields,
        usedParameters: row.used_parameters,
        dateZoom: row.date_zoom,
        isPivoted: row.is_pivoted,
        context: row.context,
        totalRowCount:
            row.total_row_count === null ? null : Number(row.total_row_count),
    });
    if (!query) return null;
    return {
        queryUuid: row.query_uuid,
        createdAt: row.created_at,
        projectUuid: row.project_uuid,
        userUuid: row.created_by_user_uuid,
        context: row.context,
        cacheKey: row.cache_key,
        cacheGeneration: row.cache_generation,
        ranOnWarehouse: !row.is_cache_hit && !row.is_pre_aggregate,
        hasResults: row.has_results,
        resultsExpireAt: row.results_expires_at,
        cacheInvalidatedAt: row.cache_invalidated_at,
        warehouseMs: Number(row.warehouse_ms),
        bytesBilled: Number(row.bytes_billed),
        query,
    };
};

const BATCH_SIZE = 500;

type Cursor = { createdAt: Date; queryUuid: string };

// Keyset pages keep memory flat and never hold a transaction open for long.
const readBatch = async (
    db: Knex,
    scope: Scope,
    cursor: Cursor,
    end: Date,
): Promise<HistoryRow[]> =>
    db.transaction(
        async (trx) => {
            const { rows } = await trx.raw<{ rows: HistoryRow[] }>(
                HISTORY_SQL(scope),
                [
                    scope.uuid,
                    cursor.createdAt,
                    cursor.queryUuid,
                    end,
                    BATCH_SIZE,
                ],
            );
            return rows;
        },
        { readOnly: true },
    );

const percent = (part: number, total: number) =>
    total === 0 ? '0%' : `${((100 * part) / total).toFixed(1)}%`;

const topEntries = (counts: Record<string, number>, size: number) =>
    Object.entries(counts)
        .sort(([, a], [, b]) => b - a)
        .slice(0, size)
        .map(([key, count]) => `${key} ${count}`)
        .join(', ');

const print = (summary: ReplaySummary) => {
    console.info(
        `Rows read: ${summary.rowsRead}. Warehouse runs: ${
            summary.warehouseRuns
        } (${(summary.warehouseMs / 60_000).toFixed(1)} warehouse minutes).`,
    );
    const toRow = (outcome: ReplaySummary['outcomes'][number]) => ({
        outcome: outcome.outcome,
        queries: outcome.queries,
        'of runs': percent(outcome.queries, summary.warehouseRuns),
        'same user': outcome.derivable ? outcome.sameUserQueries : '',
        'warehouse min': (outcome.warehouseMs / 60_000).toFixed(1),
        'of time': percent(outcome.warehouseMs, summary.warehouseMs),
        'GB billed': (outcome.bytesBilled / 1e9).toFixed(2),
        'median parent age s':
            outcome.medianParentAgeSeconds === null
                ? ''
                : Math.round(outcome.medianParentAgeSeconds),
        'top contexts': topEntries(outcome.contexts, 3),
    });
    console.info('\nServable from an earlier result, by most expensive step:');
    console.table(summary.outcomes.filter((o) => o.derivable).map(toRow));
    console.info('\nNot servable, by the closest candidate’s blocker:');
    console.table(summary.outcomes.filter((o) => !o.derivable).map(toRow));
};

const toPositiveNumber = (value: string, name: string) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`--${name} must be a positive number\n\n${USAGE}`);
    }
    return parsed;
};

const main = async () => {
    const { values } = parseArgs({
        options: {
            organization: { type: 'string' },
            project: { type: 'string' },
            days: { type: 'string', default: '30' },
            'window-hours': { type: 'string', default: '24' },
            examples: { type: 'string', default: '5' },
            out: { type: 'string' },
        },
    });
    if (!values.organization === !values.project) {
        throw new Error(USAGE);
    }
    const scope: Scope = values.project
        ? { column: 'project_uuid', uuid: values.project }
        : { column: 'organization_uuid', uuid: values.organization! };
    const days = Math.ceil(toPositiveNumber(values.days, 'days'));

    const db = knex({
        client: 'pg',
        connection: process.env.PGCONNECTIONURI ?? {
            host: process.env.PGHOST,
            port: Number(process.env.PGPORT ?? 5432),
            user: process.env.PGUSER,
            password: process.env.PGPASSWORD,
            database: process.env.PGDATABASE,
        },
        pool: { min: 0, max: 1 },
    });

    const replay = new ResultReuseReplay({
        windowMs:
            toPositiveNumber(values['window-hours'], 'window-hours') *
            60 *
            60 *
            1000,
        maxExamples: Math.floor(Number(values.examples)) || 0,
    });

    try {
        const end = new Date();
        let cursor: Cursor = {
            createdAt: new Date(end.getTime() - days * DAY_MS),
            queryUuid: '00000000-0000-0000-0000-000000000000',
        };
        /* eslint-disable no-await-in-loop -- pages are read in order */
        for (;;) {
            const rows = await readBatch(db, scope, cursor, end);
            rows.forEach((row) => {
                const replayRow = toReplayRow(row);
                if (replayRow) replay.add(replayRow);
            });
            if (rows.length < BATCH_SIZE) break;
            const last = rows[rows.length - 1];
            cursor = { createdAt: last.created_at, queryUuid: last.query_uuid };
        }
        /* eslint-enable no-await-in-loop */
    } finally {
        await db.destroy();
    }

    const summary = replay.summarize();
    print(summary);
    if (values.out) {
        await writeFile(values.out, JSON.stringify(summary, null, 2));
        console.info(`\nFull summary written to ${values.out}`);
    }
};

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
