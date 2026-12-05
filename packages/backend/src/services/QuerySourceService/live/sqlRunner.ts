import {
    getLiveIntegrationCatalogEntry,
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

/** Whether a live source runs SQL over its tables: its catalog is the SQL kind. */
export const isSqlLiveExplore = (explore: Explore): boolean =>
    explore.apiSource !== undefined &&
    isLiveIntegrationRegistered(explore.apiSource.integration) &&
    getLiveIntegration(explore.apiSource.integration).catalog.kind === 'sql';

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
    const renamed = compiled.columns.find(
        (column) => column.name !== column.source,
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
    return {
        ...compiled.metricQuery,
        limit: Math.min(
            compiled.metricQuery.limit,
            limit ?? compiled.metricQuery.limit,
        ),
    };
};
