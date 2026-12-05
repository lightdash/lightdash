import {
    getItemId,
    getLiveIntegrationCatalogEntry,
    isAndFilterGroup,
    isFilterRule,
    MetricType,
    ParameterError,
    type AdditionalMetric,
    type Explore,
    type FilterGroup,
    type FilterGroupItem,
    type IntrinsicUserAttributes,
    type MetricQuery,
    type UserAttributeValueMap,
} from '@lightdash/common';
import { replaceUserAttributesAsStrings } from '../../../utils/QueryBuilder/utils';
import { assertLiveQuery } from './explores/definition';
import { getLqlReads, governLiveQuery } from './governance';
import {
    compileLqlToMetricQuery,
    LIVE_SQL_SCHEMA,
    LQL_ROW_COUNT_METRIC,
} from './lql/compile';
import { LqlSyntaxError, parseLql } from './lql/parse';
import {
    getLqlColumnRefs,
    LqlUnsupportedError,
    validateLqlStatement,
} from './lql/tree';
import { planLiveQuery } from './pipeline/plan';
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

/**
 * Whether SQL can read a live explore as a table: a SQL or Records source,
 * whose tables are objects. A Reports source's grain comes from the
 * report, so it isn't a free table.
 */
export const isSqlLiveExplore = (explore: Explore): boolean =>
    explore.apiSource !== undefined &&
    isLiveIntegrationRegistered(explore.apiSource.integration) &&
    getLiveIntegration(explore.apiSource.integration).catalog.kind !==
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
 * part.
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
            return compileLqlToMetricQuery(select, explore);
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

/**
 * A SQL query on one live table, as its source runs it: a metric query the
 * planner splits, or one query in the vendor's language transpiled from
 * the governed parse tree.
 */
export type LiveSqlQuery =
    | { kind: 'metric_query'; metricQuery: MetricQuery }
    | { kind: 'transpiled'; query: string };

/**
 * The table's row filter in the integration's language, user attributes
 * filled in: undefined when it has none, null when it can't be written.
 */
const getRowFilter = (
    explore: Explore,
    userAttributes: UserAttributeValueMap,
    intrinsicUserAttributes: IntrinsicUserAttributes,
): string | undefined | null => {
    const filtered = Object.values(explore.tables).filter(
        ({ sqlWhere, uncompiledSqlWhere }) => sqlWhere || uncompiledSqlWhere,
    );
    if (filtered.length === 0) return undefined;
    const base = explore.tables[explore.baseTable];
    const { warehouseSqlBuilder } = getLiveIntegration(
        explore.apiSource!.integration,
    ).query;
    // Only the table a transpiled query reads can be filtered by it
    if (
        filtered.some((table) => table !== base) ||
        !base.sqlWhere ||
        !warehouseSqlBuilder
    ) {
        return null;
    }
    return replaceUserAttributesAsStrings(
        base.sqlWhere,
        intrinsicUserAttributes,
        userAttributes,
        warehouseSqlBuilder,
    );
};

/** The SELECT list's output names, for telling columns from aliases. */
const getSelectAliases = (tree: unknown): string[] => {
    const statements =
        typeof tree === 'object' && tree !== null && 'statements' in tree
            ? tree.statements
            : [];
    const [statement] = Array.isArray(statements) ? statements : [];
    const selectList: unknown = statement?.node?.select_list;
    return Array.isArray(selectList)
        ? selectList.flatMap((item: { alias?: unknown }) =>
              typeof item?.alias === 'string' && item.alias !== ''
                  ? [item.alias]
                  : [],
          )
        : [];
};

/**
 * The query in the vendor's own language, when its integration can write
 * it: governed like any live query, with the row filter in the query.
 */
const transpileLiveSql = async ({
    sql,
    explore,
    userAttributes,
    intrinsicUserAttributes,
    now,
}: {
    sql: string;
    explore: Explore;
    userAttributes: UserAttributeValueMap;
    intrinsicUserAttributes: IntrinsicUserAttributes;
    now: Date;
}): Promise<LiveSqlQuery | undefined> => {
    const { apiSource } = explore;
    if (!apiSource || !isLiveIntegrationRegistered(apiSource.integration)) {
        return undefined;
    }
    const { transpile } = getLiveIntegration(apiSource.integration).query;
    if (!transpile) return undefined;
    const tree = await parseLql(sql).catch((e) => {
        if (e instanceof LqlSyntaxError) return undefined;
        throw e;
    });
    if (tree === undefined) return undefined;
    const rowFilter = getRowFilter(
        explore,
        userAttributes,
        intrinsicUserAttributes,
    );
    if (rowFilter === null) return undefined;
    const query = transpile({ tree, explore, rowFilter, now });
    if (query === undefined) return undefined;
    // The same permissions step as every live query; the transpiled query
    // reads only the table and filters its rows itself
    const aliases = new Set(
        getSelectAliases(tree).map((alias) => alias.toLowerCase()),
    );
    governLiveQuery({
        explore,
        reads: {
            tables: findLiveTables(tree),
            fieldIds: [
                ...new Set(
                    getLqlColumnRefs(tree).flatMap(({ column_names: names }) =>
                        names.length === 1 &&
                        aliases.has(names[0].toLowerCase())
                            ? []
                            : [names[names.length - 1]],
                    ),
                ),
            ],
        },
        rowFilters: 'applied',
    });
    return { kind: 'transpiled', query };
};

/** A refusal SQL's metric query path gave, which another strategy may answer. */
const isLiveRefusal = (error: unknown): error is ParameterError =>
    error instanceof ParameterError &&
    typeof error.data?.liveSourceErrorCode === 'string';

/**
 * How a SQL query on a live table runs, trying in order: the vendor
 * answers its metric query whole, the integration transpiles it to its
 * own language, DuckDB computes what the vendor can't on top of its rows,
 * or it refuses with the metric query's reason.
 */
export const planLiveSql = async ({
    sql,
    explore,
    limit,
    userAttributes,
    intrinsicUserAttributes,
    timezone,
    now,
}: {
    sql: string;
    explore: Explore;
    limit: number | undefined;
    userAttributes: UserAttributeValueMap;
    intrinsicUserAttributes: IntrinsicUserAttributes;
    timezone: string;
    now: Date;
}): Promise<LiveSqlQuery> => {
    const transpile = () =>
        transpileLiveSql({
            sql,
            explore,
            userAttributes,
            intrinsicUserAttributes,
            now,
        });
    let metricQuery: MetricQuery;
    try {
        metricQuery = await compileLiveSql({ sql, explore, limit });
    } catch (error) {
        if (!isLiveRefusal(error)) throw error;
        const transpiled = await transpile();
        if (transpiled) return transpiled;
        throw error;
    }
    const passesThrough = (() => {
        try {
            assertLiveQuery(explore, metricQuery);
            return (
                planLiveQuery({ explore, metricQuery, timezone, now }).local
                    .kind === 'pass_through'
            );
        } catch (error) {
            if (isLiveRefusal(error)) return false;
            throw error;
        }
    })();
    if (passesThrough) return { kind: 'metric_query', metricQuery };
    // The local step runs what the vendor can't, unless the vendor can run all of it
    return (await transpile()) ?? { kind: 'metric_query', metricQuery };
};
