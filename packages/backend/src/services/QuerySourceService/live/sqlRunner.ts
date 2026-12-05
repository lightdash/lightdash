import {
    getDimensions,
    getItemId,
    getLiveIntegrationCatalogEntry,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import {
    getLqlReads,
    getMetricQueryReads,
    governLiveQuery,
} from './governance';
import {
    compileLqlSelect,
    getLqlLocalAggregate,
    LIVE_SQL_SCHEMA,
    toLqlTableCount,
} from './lql/compile';
import { LqlSyntaxError, parseLql } from './lql/parse';
import { splitLiveSql, type LiveSqlSplit } from './lql/split';
import { LqlUnsupportedError, validateLqlStatement } from './lql/tree';
import { getNarrowingFields } from './pipeline/plan';
import { getLiveMetricRegroup } from './pipeline/regroupPlan';
import { refuseLiveQuery } from './query/refuse';
import { getLiveIntegration, isLiveIntegrationRegistered } from './registry';

export { LIVE_SQL_SCHEMA };

/** Whether SQL could name a live table at all, before parsing it. */
const LIVE_SCHEMA_PATTERN = new RegExp(
    `\\b${LIVE_SQL_SCHEMA}\\b"?\\s*\\.`,
    'i',
);

/** Every `live.<table>` a parse tree names, wherever it sits (joins, subqueries). */
const findLiveTables = (node: unknown): string[] => {
    if (Array.isArray(node)) return node.flatMap(findLiveTables);
    if (typeof node !== 'object' || node === null) return [];
    const record = node as Record<string, unknown>;
    const own =
        record.type === 'BASE_TABLE' &&
        typeof record.schema_name === 'string' &&
        record.schema_name.toLowerCase() === LIVE_SQL_SCHEMA &&
        typeof record.table_name === 'string'
            ? [record.table_name]
            : [];
    return [...own, ...Object.values(record).flatMap(findLiveTables)];
};

/** The `live.<table>` names a SQL query reads; none when it reads none or doesn't parse. */
export const getLiveSqlTables = async (sql: string): Promise<string[]> => {
    if (!LIVE_SCHEMA_PATTERN.test(sql)) return [];
    try {
        return [...new Set(findLiveTables(await parseLql(sql)))];
    } catch (e) {
        if (e instanceof LqlSyntaxError) return [];
        throw e;
    }
};

/** Whether SQL can read a live explore as a table: any registered live source's. */
export const isSqlLiveExplore = (explore: Explore): boolean =>
    explore.apiSource !== undefined &&
    isLiveIntegrationRegistered(explore.apiSource.integration);

/**
 * Whether a live explore is a Reports table, whose rows are the vendor's
 * totals: in SQL, GROUP BY sets the grain the vendor is asked for.
 */
export const isReportsLiveExplore = (explore: Explore): boolean =>
    isSqlLiveExplore(explore) &&
    explore.apiSource !== undefined &&
    getLiveIntegration(explore.apiSource.integration).catalog.kind ===
        'reports';

const refuseSql = (message: string) =>
    refuseLiveQuery('live_source.refused.sql', message);

/** SQL on a live table as what runs: the live query, and the SQL DuckDB runs over its rows. */
export type LiveSqlQuery = {
    /** The live query the vendor answers, with permissions applied by the governance step. */
    metricQuery: MetricQuery;
    /**
     * The SQL the local step runs over the live query's rows; null when the
     * whole SQL is the live query, whose rows are the result.
     */
    local: (LiveSqlSplit['local'] & { limit: number | undefined }) | null;
    /** See `LiveSqlSplit.readsEveryRow`. */
    readsEveryRow: boolean;
};

/** What a live query answering SQL also does: the SQL's local step, if any. */
export type LiveSqlRun = Pick<LiveSqlQuery, 'local' | 'readsEveryRow'>;

/**
 * A SQL query on one live table as what runs. DuckDB parses it (LQL).
 * When the whole query is a metric query's shape (one table, WHERE,
 * GROUP BY, HAVING, ORDER BY and LIMIT over its fields and metrics) the
 * vendor answers it as it is. Otherwise `splitLiveSql` gives the vendor the
 * part it can answer and DuckDB the rest: CTEs, subqueries, window
 * functions, CASE, arithmetic and renames. Either way the governance step
 * checks what the live query reads against what the user may see. A
 * Reports table's rows are the vendor's totals at the GROUP BY grain, so
 * there only the metric query's shape runs, with SUM, MIN and MAX over
 * additive columns; DuckDB never recombines the vendor's values.
 */
export const compileLiveSql = async ({
    sql,
    explore,
    limit,
}: {
    sql: string;
    explore: Explore;
    limit: number | undefined;
}): Promise<LiveSqlQuery> => {
    const label = explore.apiSource
        ? getLiveIntegrationCatalogEntry(explore.apiSource.integration)
              .messageLabel
        : explore.label;
    if (!isSqlLiveExplore(explore) || !explore.apiSource) {
        throw refuseSql(
            `${label} tables can't be queried in SQL yet. Query ${explore.label} from the explorer.`,
        );
    }
    const tree = await parseLql(sql).catch((e) => {
        if (e instanceof LqlSyntaxError) {
            throw refuseSql(
                `Can't run this SQL on ${label}: it doesn't parse: ${e.message}.`,
            );
        }
        throw e;
    });
    const reports = isReportsLiveExplore(explore);
    const whole = (() => {
        try {
            const select = validateLqlStatement(tree);
            governLiveQuery({ explore, reads: getLqlReads(select) });
            const { metricQuery } = toLqlTableCount(
                explore,
                compileLqlSelect(
                    select,
                    explore,
                    reports
                        ? {
                              isAdditive: (metric) =>
                                  getLiveMetricRegroup(explore, metric)
                                      .aggregation === 'additive',
                          }
                        : undefined,
                ),
            );
            return getLqlLocalAggregate(explore, metricQuery) === null
                ? metricQuery
                : null;
        } catch (e) {
            if (e instanceof LqlUnsupportedError) {
                if (reports) {
                    throw refuseSql(
                        `Can't run this SQL on ${label}: ${e.message}.`,
                    );
                }
                return null;
            }
            throw e;
        }
    })();
    if (!whole && reports) {
        throw refuseSql(
            `Can't run this SQL on ${label}: ${explore.label} is a Reports table, so SQL on it is one SELECT of its columns and metrics, grouped by the grain to read.`,
        );
    }
    if (whole) {
        return {
            metricQuery: {
                ...whole,
                limit: Math.min(whole.limit, limit ?? whole.limit),
            },
            local: null,
            readsEveryRow: false,
        };
    }
    const split = await splitLiveSql({
        tree,
        explore,
        label,
        maxRows: getLiveIntegration(explore.apiSource.integration).query.limits
            .maxRows,
    });
    governLiveQuery({
        explore,
        reads: getMetricQueryReads(split.metricQuery),
    });
    return { ...split, local: { ...split.local, limit } };
};

/**
 * What an agent writing SQL on a live table needs to know of its limits:
 * the most rows its live query reads, the fields that narrow it, and the
 * dates it reads when SQL names none.
 */
export const getLiveSqlLimits = (explore: Explore): string[] => {
    const { apiSource } = explore;
    if (!apiSource || !isSqlLiveExplore(explore)) return [];
    const { maxRows } = getLiveIntegration(apiSource.integration).query.limits;
    const narrowBy = getNarrowingFields(explore, explore.baseTable, []);
    const dateField = apiSource.dateRange
        ? getDimensions(explore).find(
              (dimension) =>
                  getItemId(dimension) === apiSource.dateRange?.fieldId,
          )
        : undefined;
    return [
        `row cap: ${maxRows.toLocaleString('en-US')} rows per live query; past it the query refuses, never samples${
            narrowBy.length > 0
                ? `. Narrow with WHERE on ${narrowBy.join(', ')}`
                : ''
        }`,
        ...(apiSource.dateRange
            ? [
                  `default dates: without a WHERE on ${
                      dateField
                          ? getItemId(dateField)
                          : apiSource.dateRange.fieldId
                  } it reads the last ${apiSource.dateRange.defaultDays} days`,
              ]
            : []),
    ];
};
