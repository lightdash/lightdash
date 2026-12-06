import {
    getDimensions,
    getItemId,
    getLiveIntegrationCatalogEntry,
    type DimensionType,
    type Explore,
    type ItemsMap,
    type MetricQuery,
    type ParametersValuesMap,
    type PivotConfiguration,
    type ResultColumns,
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
import { getLiveSqlRename, splitLiveSql, type LiveSqlSplit } from './lql/split';
import { LqlUnsupportedError, validateLqlStatement } from './lql/tree';
import { getNarrowingFields, listsLiveRecords } from './pipeline/plan';
import { getLiveMetricRegroup } from './pipeline/regroupPlan';
import { runLiveSqlLocalStep } from './pipeline/sqlQuery';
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
        // Parameter and user attribute references are values, which change no table it reads
        const tree = await parseLql(sql.replace(/\$\{[^}]*\}/g, 'NULL'));
        return [...new Set(findLiveTables(tree))];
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

/** What refusals call a live table's source, such as "PostHog". */
const getLiveSqlLabel = (explore: Explore) =>
    explore.apiSource
        ? getLiveIntegrationCatalogEntry(explore.apiSource.integration)
              .messageLabel
        : explore.label;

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

/**
 * How a saved SQL chart shapes its SQL's rows, as on a warehouse: its pivot,
 * and the fields its columns read as.
 */
export type LiveSqlChart = {
    pivotConfiguration: PivotConfiguration | undefined;
    itemsMap: ItemsMap;
    usedParameters: ParametersValuesMap;
    /** The user SQL's columns, before the chart's grouping and pivot. */
    originalColumns: ResultColumns;
};

/** What a live query answering SQL also does: the SQL's local step, if any, and a chart's shaping. */
export type LiveSqlRun = Pick<LiveSqlQuery, 'local' | 'readsEveryRow'> & {
    chart?: LiveSqlChart;
};

/**
 * A SQL query on one live table as what runs. DuckDB parses it (LQL).
 * When the whole query is a metric query's shape (one table, WHERE,
 * GROUP BY, HAVING, ORDER BY and LIMIT over its fields and metrics) the
 * vendor answers it as it is. Otherwise `splitLiveSql` gives the vendor the
 * part it can answer and DuckDB the rest: CTEs, subqueries, window
 * functions, CASE, arithmetic and renames. Either way the governance step
 * checks what the live query reads against what the user may see. A
 * Reports table's rows are the vendor's totals at the GROUP BY grain, so
 * there only the metric query's shape runs, with SUM over additive
 * columns; DuckDB never recombines the vendor's values.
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
    const label = getLiveSqlLabel(explore);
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
    const { maxRows } = getLiveIntegration(explore.apiSource.integration).query
        .limits;
    const whole = (() => {
        try {
            const select = validateLqlStatement(tree);
            governLiveQuery({ explore, reads: getLqlReads(select, explore) });
            const { metricQuery, columns, readsEveryRow } = toLqlTableCount(
                explore,
                compileLqlSelect(select, explore, {
                    maxRows,
                    reports: reports
                        ? {
                              isAdditive: (metric) =>
                                  getLiveMetricRegroup(explore, metric)
                                      .aggregation === 'additive',
                              weekStart:
                                  getLiveIntegration(
                                      explore.apiSource.integration,
                                  ).query.weekStart ?? null,
                          }
                        : undefined,
                    listsRecords: reports
                        ? undefined
                        : (query) => listsLiveRecords(explore, query),
                }),
            );
            if (getLqlLocalAggregate(explore, metricQuery) !== null) {
                return null;
            }
            // A bare column, or one named with AS, keeps the name the SQL
            // gives it, as `*` gives plain names; anything else is returned
            // under its field id
            if (select.select_list.some((item) => item.class === 'STAR')) {
                return { metricQuery, readsEveryRow, columns };
            }
            return {
                metricQuery,
                readsEveryRow,
                columns: columns.map((column, index) => {
                    const item = select.select_list[index];
                    return item?.alias || item?.class === 'COLUMN_REF'
                        ? column
                        : { ...column, name: column.fieldId };
                }),
            };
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
        // A query reading every row it matches reads them all, or refuses;
        // a shorter display limit then applies to its rows in DuckDB
        const showsFewer =
            whole.readsEveryRow &&
            limit !== undefined &&
            limit < whole.metricQuery.limit;
        const rename = getLiveSqlRename(explore, whole.columns, showsFewer);
        return {
            metricQuery: whole.readsEveryRow
                ? whole.metricQuery
                : {
                      ...whole.metricQuery,
                      limit: Math.min(
                          whole.metricQuery.limit,
                          limit ?? whole.metricQuery.limit,
                      ),
                  },
            local: rename && { ...rename, limit },
            readsEveryRow: whole.readsEveryRow,
        };
    }
    const split = await splitLiveSql({ tree, explore, label, maxRows });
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

/**
 * SQL as a subquery, which is never a metric query's shape, so it always
 * splits and DuckDB returns its rows keyed by the SQL's own column names.
 * The line break keeps a trailing comment from swallowing the parenthesis.
 */
const asLiveSqlSubquery = (sql: string) =>
    `SELECT * FROM (${sql.trim().replace(/;+$/, '')}\n) AS live_sql`;

/**
 * SQL on a live table whose rows a chart reads by column name, such as a
 * saved SQL chart's wrapping SQL: always a local step, never the bare live
 * query, whose rows are keyed by field.
 */
export const compileLiveSqlRows = async ({
    sql,
    explore,
    limit,
}: {
    sql: string;
    explore: Explore;
    limit: number | undefined;
}): Promise<
    Omit<LiveSqlQuery, 'local'> & { local: NonNullable<LiveSqlQuery['local']> }
> => {
    if (isReportsLiveExplore(explore)) {
        throw refuseSql(
            `Can't chart this SQL on ${getLiveSqlLabel(explore)}: ${explore.label} is a Reports table, whose rows are the vendor's totals, so its SQL can't be pivoted or wrapped. Run it in the SQL runner, or chart ${explore.label} from the explorer.`,
        );
    }
    const { local, ...query } = await compileLiveSql({
        sql: asLiveSqlSubquery(sql),
        explore,
        limit,
    });
    if (!local) {
        throw new Error('SQL on a live table read no local step');
    }
    return { ...query, local };
};

/**
 * The columns SQL on a live table returns, read without calling the source:
 * DuckDB runs the SQL over no rows, typed as the live query would return
 * them. Refuses as running the SQL would.
 */
export const describeLiveSql = async ({
    sql,
    explore,
}: {
    sql: string;
    explore: Explore;
}): Promise<{ name: string; type: DimensionType }[]> => {
    const { local } = await compileLiveSqlRows({ sql, explore, limit: 0 });
    const { columns } = await runLiveSqlLocalStep({
        local,
        rows: { rows: [], columns: {} },
        limit: 0,
        label: getLiveSqlLabel(explore),
    });
    return Object.values(columns).map(({ reference, type }) => ({
        name: reference,
        type,
    }));
};
