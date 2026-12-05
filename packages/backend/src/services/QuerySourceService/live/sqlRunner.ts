import {
    getItemId,
    getLiveIntegrationCatalogEntry,
    isAndFilterGroup,
    isFilterRule,
    MetricType,
    type AdditionalMetric,
    type Explore,
    type FilterGroup,
    type FilterGroupItem,
    type MetricQuery,
} from '@lightdash/common';
import { getLqlReads, governLiveQuery } from './governance';
import {
    compileLqlToMetricQuery,
    LIVE_SQL_SCHEMA,
    LQL_ROW_COUNT_METRIC,
} from './lql/compile';
import { LqlSyntaxError, parseLql } from './lql/parse';
import { LqlUnsupportedError, validateLqlStatement } from './lql/tree';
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

/** What SQL compiles `COUNT(*)` to: an ad-hoc count of rows. */
const isRowCount = (metric: AdditionalMetric) =>
    metric.name === LQL_ROW_COUNT_METRIC &&
    metric.type === MetricType.COUNT &&
    metric.sql === '*';

const renameFilterTargets = (
    group: FilterGroup,
    rename: (fieldId: string) => string,
): FilterGroup => {
    const renameItem = (item: FilterGroupItem): FilterGroupItem =>
        isFilterRule(item)
            ? { ...item, target: { fieldId: rename(item.target.fieldId) } }
            : renameFilterTargets(item, rename);
    return isAndFilterGroup(group)
        ? { ...group, and: group.and.map(renameItem) }
        : { ...group, or: group.or.map(renameItem) };
};

/**
 * `COUNT(*)` reads as the table's own Count, which every live source
 * answers, rather than an ad-hoc metric most can't run. Tables without a
 * Count keep the ad-hoc one.
 */
const toTableCount = (
    explore: Explore,
    metricQuery: MetricQuery,
): MetricQuery => {
    const rowCount = metricQuery.additionalMetrics?.find(isRowCount);
    const count = Object.values(
        explore.tables[explore.baseTable]?.metrics ?? {},
    ).find(({ name, type }) => name === 'count' && type === MetricType.COUNT);
    if (!rowCount || !count) return metricQuery;
    const from = getItemId(rowCount);
    const to = getItemId(count);
    const rename = (fieldId: string) => (fieldId === from ? to : fieldId);
    return {
        ...metricQuery,
        metrics: [...new Set(metricQuery.metrics.map(rename))],
        sorts: metricQuery.sorts.map((sort) => ({
            ...sort,
            fieldId: rename(sort.fieldId),
        })),
        filters: {
            ...metricQuery.filters,
            ...(metricQuery.filters.metrics
                ? {
                      metrics: renameFilterTargets(
                          metricQuery.filters.metrics,
                          rename,
                      ),
                  }
                : {}),
        },
        additionalMetrics: metricQuery.additionalMetrics?.filter(
            (metric) => metric !== rowCount,
        ),
    };
};

const refuseSql = (message: string) =>
    refuseLiveQuery('live_source.refused.sql', message);

/**
 * A SQL query on one live table as the live query its source runs. DuckDB
 * parses it (LQL), the validator keeps the tree to the shapes Lightdash
 * reads, the governance step checks what it reads against what the user
 * may see, and only a metric query's shape compiles: one table, WHERE,
 * GROUP BY, HAVING, ORDER BY and LIMIT. Anything else refuses, naming the
 * part. On a Reports table GROUP BY sets the grain the vendor is asked
 * for, and only SUM, MIN and MAX over additive columns aggregate.
 */
export const compileLiveSql = async ({
    sql,
    explore,
    limit,
}: {
    sql: string;
    explore: Explore;
    limit: number | undefined;
}): Promise<MetricQuery> => {
    const label = explore.apiSource
        ? getLiveIntegrationCatalogEntry(explore.apiSource.integration)
              .messageLabel
        : explore.label;
    if (!isSqlLiveExplore(explore)) {
        throw refuseSql(
            `${label} tables can't be queried in SQL yet. Query ${explore.label} from the explorer.`,
        );
    }
    const compiled = await (async () => {
        try {
            const select = validateLqlStatement(await parseLql(sql));
            governLiveQuery({ explore, reads: getLqlReads(select) });
            return compileLqlToMetricQuery(
                select,
                explore,
                isReportsLiveExplore(explore)
                    ? {
                          isAdditive: (metric) =>
                              getLiveMetricRegroup(explore, metric)
                                  .aggregation === 'additive',
                      }
                    : undefined,
            );
        } catch (e) {
            if (e instanceof LqlSyntaxError) {
                throw refuseSql(
                    `Can't run this SQL on ${label}: it doesn't parse: ${e.message}.`,
                );
            }
            if (e instanceof LqlUnsupportedError) {
                throw refuseSql(
                    `Can't run this SQL on ${label}: ${e.message}.`,
                );
            }
            throw e;
        }
    })();
    const metricQuery = toTableCount(explore, compiled);
    const [aggregate] = metricQuery.additionalMetrics ?? [];
    if (
        aggregate &&
        explore.apiSource?.capabilities?.pushdown.customMetrics !== 'native'
    ) {
        // eslint-disable-next-line no-nested-ternary
        const expression = isRowCount(aggregate)
            ? 'COUNT(*)'
            : aggregate.baseDimensionName
              ? `${aggregate.type.toUpperCase()}(${aggregate.baseDimensionName})`
              : aggregate.name;
        throw refuseSql(
            `Can't run this SQL on ${label}: ${expression} isn't a metric of ${explore.label}, and ${label} can't compute it in SQL. Select one of its metrics, or add ${expression} to its model as a metric.`,
        );
    }
    return {
        ...metricQuery,
        limit: Math.min(metricQuery.limit, limit ?? metricQuery.limit),
    };
};
