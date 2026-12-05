import {
    getItemId,
    getLiveIntegrationCatalogEntry,
    MetricType,
    type AdditionalMetric,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { astVisitor, parse, type Statement } from 'pgsql-ast-parser';
import { toPgWireTable } from '../../../ee/postgresWire/exploreTable';
import {
    compileSqlToMetricQuery,
    SqlCompileError,
} from '../../../ee/postgresWire/sqlToMetricQuery';
import { refuseLiveQuery } from './query/refuse';
import { getLiveIntegration, isLiveIntegrationRegistered } from './registry';

/** The schema SQL reads live source tables from: `SELECT ... FROM live.<table>`. */
export const LIVE_SQL_SCHEMA = 'live';

const parseOrNull = (sql: string): Statement[] | null => {
    try {
        return parse(sql);
    } catch {
        return null;
    }
};

/** The names a query's SELECT list gives its columns with AS. */
const getSelectAliases = (sql: string): Set<string> => {
    const [statement] = parseOrNull(sql) ?? [];
    if (statement?.type !== 'select') return new Set();
    return new Set(
        (statement.columns ?? []).flatMap((column) =>
            column.alias ? [column.alias.name] : [],
        ),
    );
};

/** The `live.<table>` names a SQL query reads; none when it reads none or doesn't parse. */
export const getLiveSqlTables = (sql: string): string[] => {
    const statements = parseOrNull(sql);
    if (!statements) return [];
    const names = new Set<string>();
    const visitor = astVisitor(() => ({
        tableRef: (table) => {
            if (table.schema?.toLowerCase() === LIVE_SQL_SCHEMA) {
                names.add(table.name);
            }
        },
    }));
    statements.forEach((statement) => visitor.statement(statement));
    return [...names];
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

/** What pgwire compiles `COUNT(*)` to: an ad-hoc count of rows. */
const isRowCount = (metric: AdditionalMetric) =>
    metric.type === MetricType.COUNT && metric.sql === '*';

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
    // HAVING can't name COUNT(*) on a live table (only an alias, which refuses), so selection and sorts do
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
        additionalMetrics: metricQuery.additionalMetrics?.filter(
            (metric) => metric !== rowCount,
        ),
    };
};

const refuseSql = (message: string) =>
    refuseLiveQuery('live_source.refused.sql', message);

/**
 * A SQL query on one live table as the live query its source runs. Only a
 * metric query's shape compiles: one table, WHERE, GROUP BY, HAVING,
 * ORDER BY and LIMIT. Anything else refuses, naming the part.
 */
export const compileLiveSql = ({
    sql,
    explore,
    limit,
}: {
    sql: string;
    explore: Explore;
    limit: number | undefined;
}): MetricQuery => {
    const label = explore.apiSource
        ? getLiveIntegrationCatalogEntry(explore.apiSource.integration)
              .messageLabel
        : explore.label;
    if (!isSqlLiveExplore(explore)) {
        throw refuseSql(
            `${label} tables can't be queried in SQL yet. Query ${explore.label} from the explorer.`,
        );
    }
    const compiled = (() => {
        try {
            return compileSqlToMetricQuery(sql, [toPgWireTable(explore)]);
        } catch (e) {
            if (e instanceof SqlCompileError) {
                throw refuseSql(
                    `Can't run this SQL on ${label}: ${e.message}${
                        e.hint ? `. ${e.hint}` : ''
                    }.`,
                );
            }
            throw e;
        }
    })();
    const [calculation] = compiled.metricQuery.tableCalculations;
    if (calculation) {
        throw refuseSql(
            `Can't run this SQL on ${label}: "${calculation.name}" isn't a column of ${explore.label}. Window functions and expressions over columns aren't supported on live tables.`,
        );
    }
    // Rows come back under each column's key, so a name given with AS would be lost
    const aliases = getSelectAliases(sql);
    const renamed = compiled.columns.find(
        (column) => column.name !== column.source && aliases.has(column.name),
    );
    if (renamed) {
        throw refuseSql(
            `Can't run this SQL on ${label}: "${renamed.name}" renames ${renamed.source}. Live tables return each column under its column key, so select it without AS.`,
        );
    }
    const duplicate = compiled.columns.find(
        ({ source }, index) =>
            compiled.columns.findIndex((column) => column.source === source) !==
            index,
    );
    if (duplicate) {
        throw refuseSql(
            `Can't run this SQL on ${label}: it selects ${duplicate.source} twice. Select each column once.`,
        );
    }
    const metricQuery = toTableCount(explore, compiled.metricQuery);
    const [aggregate] = metricQuery.additionalMetrics ?? [];
    if (
        aggregate &&
        explore.apiSource?.capabilities?.pushdown.customMetrics !== 'native'
    ) {
        const expression = aggregate.baseDimensionName
            ? `${aggregate.type.toUpperCase()}(${aggregate.baseDimensionName})`
            : aggregate.name;
        throw refuseSql(
            `Can't run this SQL on ${label}: ${expression} isn't a metric of ${explore.label}, and ${label} can't compute it in SQL. Select one of its metrics, or add ${expression} to its model as a metric.`,
        );
    }
    return {
        ...metricQuery,
        limit: Math.min(
            compiled.metricQuery.limit,
            limit ?? compiled.metricQuery.limit,
        ),
    };
};
