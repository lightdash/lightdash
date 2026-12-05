import {
    getItemId,
    getItemMap,
    isAndFilterGroup,
    isDimension,
    isFilterGroup,
    isMetric,
    MetricType,
    type Explore,
    type FilterGroup,
    type FilterGroupItem,
    type MetricQuery,
} from '@lightdash/common';
import {
    astVisitor,
    parse,
    type SelectFromStatement,
    type Statement,
} from 'pgsql-ast-parser';
import {
    compileSqlToMetricQuery,
    PGWIRE_DEFAULT_LIMIT,
    SqlCompileError,
} from '../../../../ee/postgresWire/sqlToMetricQuery';
import {
    type PgWireColumn,
    type PgWireField,
} from '../../../../ee/postgresWire/types';
import { getLiveExplore } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';

/**
 * The schema SQL names a live source table in: `live.<explore name>`, such
 * as `live.posthog_events`. Reserved, so a warehouse table never runs live
 * because its name happens to match a live source's.
 */
export const LIVE_SQL_SCHEMA = 'live';

const parseOrNull = (sql: string): Statement[] | null => {
    try {
        return parse(sql);
    } catch {
        return null;
    }
};

/**
 * The live explore a single SELECT reads first, when it names one as
 * `live.<explore name>`. Null sends the SQL to the warehouse as written,
 * as it does SQL that isn't one statement Postgres's grammar parses.
 */
export const getLiveSqlExploreName = (sql: string): string | null => {
    const statements = parseOrNull(sql);
    if (!statements || statements.length !== 1) return null;
    const [statement] = statements;
    if (statement.type !== 'select') return null;
    const [from] = statement.from ?? [];
    if (!from || from.type !== 'table') return null;
    return from.name.schema?.toLowerCase() === LIVE_SQL_SCHEMA
        ? from.name.name
        : null;
};

const SUPPORTED =
    'SQL on a live source reads one table with SELECT, WHERE, GROUP BY, HAVING, ORDER BY and LIMIT';

const refuseSql = (unsupported: string) =>
    refuseLiveQuery(
        'live_source.refused.sql',
        `${SUPPORTED}; this query uses ${unsupported}.`,
    );

/** The first part of `select` a live query can't express, if any. */
const findUnsupportedPart = (select: SelectFromStatement): string | null => {
    const from = select.from ?? [];
    if (from.length === 0) return 'no table';
    if (from.length > 1 || from.some((item) => item.join)) {
        return 'more than one table';
    }
    if (from[0].type === 'statement') return 'a subquery in FROM';
    if (from[0].type === 'call') return 'a function in FROM';
    if (select.distinct) return 'SELECT DISTINCT';
    let found: string | null = null;
    const visitor = astVisitor((visit) => ({
        select: (inner) => {
            if (inner !== select) found ??= 'a subquery';
            else visit.super().select(inner);
        },
        union: () => {
            found ??= 'UNION';
        },
        with: () => {
            found ??= 'WITH';
        },
        call: (call) => {
            if (call.over) found ??= 'a window function';
            visit.super().call(call);
        },
    }));
    visitor.statement(select);
    return found;
};

/**
 * Refuses SQL that isn't one metric query on one table, naming the part it
 * can't run: a live query is one metric query. Returns the SELECT.
 */
const toMetricQueryShape = (sql: string): SelectFromStatement => {
    const statements = parseOrNull(sql);
    if (!statements) {
        throw refuseLiveQuery(
            'live_source.refused.sql',
            `${SUPPORTED}; this query doesn't parse as one of those.`,
        );
    }
    if (statements.length !== 1) throw refuseSql('more than one statement');
    const [statement] = statements;
    switch (statement.type) {
        case 'select': {
            const unsupported = findUnsupportedPart(statement);
            if (unsupported) throw refuseSql(unsupported);
            return statement;
        }
        case 'union':
        case 'union all':
            throw refuseSql('UNION');
        case 'with':
        case 'with recursive':
            throw refuseSql('WITH');
        default:
            throw refuseSql(`a ${statement.type.toUpperCase()} statement`);
    }
};

/** The live query a SQL statement runs, and the columns it returns. */
export type CompiledLiveSql = {
    metricQuery: MetricQuery;
    /** Each output column in SELECT order: its name and the field it reads. */
    columns: Pick<PgWireColumn, 'name' | 'source'>[];
};

/**
 * The explore's own Count, which `COUNT(*)` names: the live source models
 * it as the table's one shown metric typed COUNT.
 */
const getCountMetricId = (explore: Explore): string | null => {
    const counts = Object.values(
        explore.tables[explore.baseTable]?.metrics ?? {},
    ).filter((metric) => metric.type === MetricType.COUNT && !metric.hidden);
    return counts.length === 1 ? getItemId(counts[0]) : null;
};

/** The base table's shown fields, named by field id, column key or name. */
const toPgWireFields = (explore: Explore): PgWireField[] => {
    const { fields: rules } = getLiveExplore(explore);
    return Object.values(getItemMap(explore)).flatMap((item): PgWireField[] => {
        if (!isDimension(item) && !isMetric(item)) return [];
        if (item.hidden || item.table !== explore.baseTable) return [];
        const fieldId = getItemId(item);
        const column = rules[fieldId]?.column;
        return [
            {
                fieldId,
                aliases: column ? [column, item.name] : [item.name],
                table: item.table,
                name: item.name,
                kind: isDimension(item) ? 'dimension' : 'metric',
                type: item.type,
                description: item.description ?? null,
                timeInterval: null,
            },
        ];
    });
};

const renameFilterItem = (
    item: FilterGroupItem,
    rename: (fieldId: string) => string,
): FilterGroupItem => {
    if (!isFilterGroup(item)) {
        return {
            ...item,
            target: { ...item.target, fieldId: rename(item.target.fieldId) },
        };
    }
    return isAndFilterGroup(item)
        ? { ...item, and: item.and.map((i) => renameFilterItem(i, rename)) }
        : { ...item, or: item.or.map((i) => renameFilterItem(i, rename)) };
};

const renameFilterGroup = (
    group: FilterGroup,
    rename: (fieldId: string) => string,
) => renameFilterItem(group, rename) as FilterGroup;

/**
 * The name the SQL gives its `index`th column, when it gives one: an alias,
 * or a column it reads by name. Null for `*`, whose columns take their
 * column keys.
 */
const toColumnName = (
    select: SelectFromStatement,
    columnCount: number,
    index: number,
): string | null => {
    const written = select.columns ?? [];
    if (written.length !== columnCount) return null;
    const { alias, expr } = written[index];
    if (alias) return alias.name;
    return expr.type === 'ref' && expr.name !== '*' ? expr.name : null;
};

/**
 * Compiles SQL over one live source table into the live query it runs.
 * Columns are named by column key, field name or field id. `COUNT(*)` is
 * the table's Count; any other aggregate must be one of its metrics.
 * `limit` is the most rows the caller shows, which a smaller LIMIT lowers.
 */
export const compileLiveSql = ({
    sql,
    explore,
    limit,
}: {
    sql: string;
    explore: Explore;
    limit?: number;
}): CompiledLiveSql => {
    const select = toMetricQueryShape(sql);
    const [from] = select.from ?? [];
    if (from?.type !== 'table') throw refuseSql('no table');
    const fields = toPgWireFields(explore);
    const compiled = (() => {
        try {
            return compileSqlToMetricQuery(sql, [
                {
                    name: from.name.name,
                    fields,
                    description: null,
                    targetDatabase: explore.targetDatabase,
                },
            ]);
        } catch (error) {
            if (error instanceof SqlCompileError) {
                throw refuseLiveQuery(
                    'live_source.refused.sql',
                    [error.message, error.hint].filter(Boolean).join('. '),
                );
            }
            throw error;
        }
    })();
    const {
        additionalMetrics = [],
        customDimensions = [],
        ...rest
    } = compiled.metricQuery;
    if (customDimensions.length > 0) {
        throw refuseSql(
            'an expression over a column; select columns as they are',
        );
    }
    if (rest.tableCalculations.length > 0) {
        throw refuseSql(
            'an expression over the results; select columns and metrics as they are',
        );
    }
    const countId = getCountMetricId(explore);
    const metricNames = fields
        .filter(({ kind }) => kind === 'metric')
        .map(({ aliases, name }) => aliases?.[0] ?? name);
    const renamed = new Map(
        additionalMetrics.map((metric) => {
            if (metric.type === MetricType.COUNT && metric.sql === '*') {
                if (countId) {
                    return [`${metric.table}_${metric.name}`, countId];
                }
                throw refuseLiveQuery(
                    'live_source.refused.sql',
                    `"${from.name.name}" has no Count, so COUNT(*) can't run on it. Select one of its metrics instead: ${metricNames.join(', ')}.`,
                );
            }
            const argument = metric.baseDimensionName ?? metric.sql;
            throw refuseLiveQuery(
                'live_source.refused.sql',
                `${metric.type.toUpperCase()}(${argument}) isn't a metric of "${from.name.name}". Select one of its metrics instead: ${metricNames.join(', ')}.`,
            );
        }),
    );
    const rename = (fieldId: string) => renamed.get(fieldId) ?? fieldId;
    const keyByFieldId = new Map(
        fields.map(({ fieldId, aliases }) => [
            fieldId,
            aliases?.[0] ?? fieldId,
        ]),
    );
    const columns = compiled.columns.map(({ name, source }, index) => ({
        name:
            toColumnName(select, compiled.columns.length, index) ??
            (name === source ? (keyByFieldId.get(source) ?? name) : name),
        source: rename(source),
    }));
    const duplicate = columns.find(
        ({ name }, index) =>
            columns.findIndex((column) => column.name === name) !== index,
    );
    if (duplicate) {
        throw refuseLiveQuery(
            'live_source.refused.sql',
            `Two columns are named "${duplicate.name}": give each column its own name with AS.`,
        );
    }
    const sqlLimit = select.limit?.limit ? rest.limit : undefined;
    return {
        metricQuery: {
            ...rest,
            exploreName: explore.name,
            metrics: [...new Set(rest.metrics.map(rename))],
            filters: rest.filters.metrics
                ? {
                      ...rest.filters,
                      metrics: renameFilterGroup(rest.filters.metrics, rename),
                  }
                : rest.filters,
            sorts: rest.sorts.map((sort) => ({
                ...sort,
                fieldId: rename(sort.fieldId),
            })),
            limit: Math.min(
                sqlLimit ?? limit ?? PGWIRE_DEFAULT_LIMIT,
                limit ?? Number.MAX_SAFE_INTEGER,
            ),
        },
        columns,
    };
};

/** Result rows keyed by the SQL's column names instead of field ids. */
export const toLiveSqlRows = (
    rows: Record<string, unknown>[],
    columns: CompiledLiveSql['columns'],
): Record<string, unknown>[] =>
    rows.map((row) =>
        Object.fromEntries(
            columns.map(({ name, source }) => [name, row[source] ?? null]),
        ),
    );
