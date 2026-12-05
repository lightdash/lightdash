import {
    assertUnreachable,
    DimensionType,
    UnexpectedServerError,
    type FieldId,
    type QueryNodeId,
    type ResultColumn,
    type ResultColumns,
} from '@lightdash/common';
import { refuseLiveQuery } from '../query/refuse';
import { toLiveBinSql } from './bins';
import {
    toJsTextSql,
    toLiveFilterSql,
    toLiveSortSql,
    toSqlText,
    type LiveRowFilter,
    type LiveSqlValue,
} from './filter';
import type { LiveLocalStep, LiveRows } from './pipeline';
import type { LiveRegroupMetric } from './regroupPlan';
import {
    getLiveStoredTypes,
    LIVE_ROW_ORDINAL,
    toLiveSqlColumnRef as ref,
    toLiveSqlErrorMessage,
    withLiveSql,
    type LiveSqlColumn,
    type LiveSqlSession,
} from './sql';

/** A local step that regroups: the one kind that runs SQL. */
export type LiveRegroupStep = Extract<LiveLocalStep, { kind: 'regroup' }>;

/** The first row of each group, so groups keep the order rows came in. */
const FIRST = '__first';
/** What an `only` metric raises when its group has more than one row. */
const ONLY_ERROR = 'live_only:';
const MISSING: LiveSqlValue = { sql: 'NULL', type: DimensionType.STRING };

const toOrderId = (fieldId: FieldId) => `${fieldId}__order`;

/** The columns one step of the query hands the next, by field id. */
type Scope = Map<FieldId, LiveSqlValue>;

const valueOf = (scope: Scope, fieldId: FieldId): LiveSqlValue =>
    scope.get(fieldId) ?? MISSING;

const toSelect = (scope: Scope) =>
    [LIVE_ROW_ORDINAL, ...[...scope.keys()].map(ref)].join(', ');

/** Every name in `scope`, each read as a plain column of the step before. */
const toColumnScope = (scope: Scope): Scope =>
    new Map(
        [...scope].map(([fieldId, { type }]) => [
            fieldId,
            { sql: ref(fieldId), type },
        ]),
    );

const toWhereSql = (scope: Scope, filters: LiveRowFilter[]) =>
    filters.length === 0
        ? ''
        : ` WHERE ${filters
              .map(
                  (filter) =>
                      `(${toLiveFilterSql(valueOf(scope, filter.fieldId), filter)})`,
              )
              .join(' AND ')}`;

const toNumberSql = (value: LiveSqlValue) =>
    value.type === DimensionType.NUMBER
        ? value.sql
        : `TRY_CAST(${value.sql} AS DOUBLE)`;

/**
 * One metric over a group's rows: additive metrics sum, ratios recompute
 * from their summed parts, metrics over records run their SQL function
 * and `only` takes the group's one row.
 */
const toMetricSql = (
    metric: LiveRegroupMetric,
    scope: Scope,
    readsType: (fieldId: FieldId) => DimensionType | undefined,
): string => {
    switch (metric.combine) {
        case 'sum':
            return `sum(${toNumberSql(valueOf(scope, metric.fieldId))})`;
        case 'ratio':
            return `sum(${toNumberSql(
                valueOf(scope, metric.numerator),
            )}) / NULLIF(sum(${toNumberSql(
                valueOf(scope, metric.denominator),
            )}), 0)`;
        case 'only':
            return `CASE WHEN count(*) > 1 THEN error(${toSqlText(
                `${ONLY_ERROR}${metric.fieldId}`,
            )}) ELSE first(${valueOf(scope, metric.fieldId).sql} ORDER BY ${LIVE_ROW_ORDINAL}) END`;
        case 'aggregate': {
            const value = valueOf(scope, metric.reads);
            switch (metric.aggregate) {
                case 'count':
                    return `count(${value.sql})`;
                case 'count_distinct':
                    return `count(DISTINCT ${value.sql})`;
                case 'sum':
                    return `sum(${toNumberSql(value)})`;
                case 'average':
                    return `avg(${toNumberSql(value)})`;
                case 'min':
                case 'max': {
                    const fn = metric.aggregate;
                    // Numbers compare as numbers, the rest as they sort
                    if (
                        (readsType(metric.reads) ?? metric.type) ===
                        DimensionType.NUMBER
                    ) {
                        return `${fn}(${toNumberSql(value)})`;
                    }
                    return `first(${value.sql} ORDER BY ${toLiveSortSql(
                        value,
                        fn === 'max',
                    ).join(', ')}, ${LIVE_ROW_ORDINAL}) FILTER (WHERE ${
                        value.sql
                    } IS NOT NULL)`;
                }
                default:
                    return assertUnreachable(
                        metric.aggregate,
                        'Unknown row aggregate',
                    );
            }
        }
        default:
            return assertUnreachable(metric, 'Unknown regroup combine');
    }
};

/** The local step's query, and how to type the columns it returns. */
export type CompiledLiveLocalStep = {
    sql: string;
    toColumns: (types: Record<string, DimensionType>) => ResultColumns;
};

/**
 * The local step as one query over the loaded fetches: joins, derived
 * columns, filters, bins, grouping with each metric's combine, computed
 * columns, metric filters, sorts and limit, in that order. Rows keep the
 * order the old row-by-row step gave them: groups by their first row,
 * sorts stable over that.
 */
export const compileLiveLocalStep = (
    local: LiveRegroupStep,
    tables: Record<QueryNodeId, LiveRows>,
): CompiledLiveLocalStep => {
    const joins = local.joins ?? [];
    const sources = [local.reads, ...joins.map((join) => join.reads)];
    const aliases = sources.map((_nodeId, index) => `t${index}`);
    const loaded = sources.map((nodeId) => {
        const table = tables[nodeId];
        if (!table) {
            throw new UnexpectedServerError(
                `Live pipeline fetch "${nodeId}" returned no rows`,
            );
        }
        return { table, types: getLiveStoredTypes(table) };
    });

    // Joined fields replace the base's of the same name, as the rows did
    const owners = new Map<FieldId, number>();
    const own = (index: number) =>
        Object.keys(loaded[index].types).forEach((fieldId) =>
            owners.set(fieldId, index),
        );
    const toSourceValue = (fieldId: FieldId): LiveSqlValue => {
        const index = owners.get(fieldId);
        return index === undefined
            ? MISSING
            : {
                  sql: `${aliases[index]}.${ref(fieldId)}`,
                  type: loaded[index].types[fieldId],
              };
    };
    own(0);
    // Keys compare as text, so an id sent as a number matches one sent as text
    const joinSql = joins.map((join, joinIndex) => {
        const index = joinIndex + 1;
        const left = toSourceValue(join.on.left);
        const rightType = loaded[index].types[join.on.right];
        const right: LiveSqlValue = rightType
            ? {
                  sql: `${aliases[index]}.${ref(join.on.right)}`,
                  type: rightType,
              }
            : MISSING;
        own(index);
        return ` ${join.type === 'left' ? 'LEFT' : 'INNER'} JOIN ${ref(
            join.reads,
        )} ${aliases[index]} ON ${toJsTextSql(left)} = ${toJsTextSql(right)}`;
    });
    const declared = (fieldId: FieldId): ResultColumn | undefined => {
        const index = owners.get(fieldId);
        return index === undefined
            ? undefined
            : loaded[index].table.columns[fieldId];
    };

    const source: Scope = new Map(
        [...owners.keys()].map((fieldId) => [fieldId, toSourceValue(fieldId)]),
    );
    const ctes: string[] = [];
    const add = (name: string, sql: string) =>
        ctes.push(`${ref(name)} AS (${sql})`);
    add(
        'src',
        `SELECT ${[
            `row_number() OVER (ORDER BY ${aliases
                .map((alias) => `${alias}.${LIVE_ROW_ORDINAL}`)
                .join(', ')}) AS ${LIVE_ROW_ORDINAL}`,
            ...[...source].map(
                ([fieldId, { sql }]) => `${sql} AS ${ref(fieldId)}`,
            ),
        ].join(', ')} FROM ${ref(local.reads)} ${aliases[0]}${joinSql.join(
            '',
        )}`,
    );

    // Derived columns: DuckDB types them, so SQL checks what they hold
    const derive = local.derive ?? [];
    const rows: Scope = toColumnScope(source);
    const toAdded = (columns: LiveSqlColumn[]) =>
        columns.map(({ fieldId, sql }) => `(${sql}) AS ${ref(fieldId)}`);
    add(
        'derived',
        `SELECT ${[toSelect(rows), ...toAdded(derive)].join(', ')} FROM src`,
    );
    derive.forEach(({ fieldId }) => rows.set(fieldId, { sql: ref(fieldId) }));

    // Filters the vendor couldn't apply, then bins
    const binned = toColumnScope(rows);
    const binSql = local.bins.flatMap((bin) => {
        const { label, order } = toLiveBinSql(
            bin,
            valueOf(rows, bin.dimensionId),
        );
        return [
            `${label} AS ${ref(bin.id)}`,
            `${order} AS ${ref(toOrderId(bin.id))}`,
        ];
    });
    add(
        'binned',
        `SELECT ${[toSelect(rows), ...binSql].join(', ')} FROM derived${toWhereSql(
            rows,
            local.where ?? [],
        )}`,
    );
    local.bins.forEach(({ id }) => {
        binned.set(id, { sql: ref(id), type: DimensionType.STRING });
        binned.set(toOrderId(id), {
            sql: ref(toOrderId(id)),
            type: DimensionType.NUMBER,
        });
    });

    // Groups, each metric combined as its kind says
    const binIds = new Set(local.bins.map(({ id }) => id));
    const groupBy = local.groupBy.filter((fieldId) => binned.has(fieldId));
    const grouped: Scope = new Map();
    const toGroupSelect = () => [
        ...local.groupBy.map((fieldId) => {
            grouped.set(fieldId, {
                sql: ref(fieldId),
                type: valueOf(binned, fieldId).type,
            });
            return `${valueOf(binned, fieldId).sql} AS ${ref(fieldId)}`;
        }),
        ...[...binIds].map((id) => {
            grouped.set(toOrderId(id), {
                sql: ref(toOrderId(id)),
                type: DimensionType.NUMBER,
            });
            return `first(${ref(toOrderId(id))} ORDER BY ${LIVE_ROW_ORDINAL}) AS ${ref(toOrderId(id))}`;
        }),
        ...local.metrics.map((metric) => {
            grouped.set(metric.fieldId, { sql: ref(metric.fieldId) });
            return `${toMetricSql(
                metric,
                binned,
                (fieldId) => declared(fieldId)?.type,
            )} AS ${ref(metric.fieldId)}`;
        }),
        `min(${LIVE_ROW_ORDINAL}) AS ${FIRST}`,
    ];
    // Metrics over no records still answer one row, as SQL's do: a count of 0
    const answersEmpty =
        local.groupBy.length === 0 &&
        local.metrics.length > 0 &&
        local.metrics.every(({ combine }) => combine === 'aggregate');
    // Rows that stay rows keep their own values and their place
    const toRowSelect = () => [
        ...[
            ...new Set([
                ...local.groupBy,
                ...local.metrics.map(({ fieldId }) => fieldId),
            ]),
        ].map((fieldId) => {
            grouped.set(fieldId, {
                sql: ref(fieldId),
                type: valueOf(binned, fieldId).type,
            });
            return `${valueOf(binned, fieldId).sql} AS ${ref(fieldId)}`;
        }),
        `${LIVE_ROW_ORDINAL} AS ${FIRST}`,
    ];
    add(
        'grouped',
        local.keepsRows
            ? `SELECT ${toRowSelect().join(', ')} FROM binned`
            : `SELECT ${toGroupSelect().join(', ')} FROM binned${
                  groupBy.length > 0
                      ? ` GROUP BY ${groupBy
                            .map((fieldId) => valueOf(binned, fieldId).sql)
                            .join(', ')}`
                      : ''
              }${groupBy.length === 0 && !answersEmpty ? ' HAVING count(*) > 0' : ''}`,
    );

    // Columns computed from the groups, such as metrics of metrics
    const compute = local.compute ?? [];
    add(
        'computed',
        `SELECT ${[
            FIRST,
            ...[...grouped.keys()].map(ref),
            ...toAdded(compute),
        ].join(', ')} FROM grouped`,
    );
    compute.forEach(({ fieldId }) =>
        grouped.set(fieldId, { sql: ref(fieldId) }),
    );

    const output = local.output ?? [
        ...local.groupBy,
        ...local.metrics.map(({ fieldId }) => fieldId),
    ];
    // A bin sorts by its place among the bins, not its label
    const sortSql = local.sorts.flatMap(({ fieldId, descending }) => {
        const sorted = binIds.has(fieldId) ? toOrderId(fieldId) : fieldId;
        const value = grouped.get(sorted);
        return value ? toLiveSortSql(value, descending) : [];
    });
    const limit = Number.isFinite(local.limit)
        ? ` LIMIT ${Math.max(0, Math.floor(local.limit))}`
        : '';
    const sql = `WITH ${ctes.join(', ')} SELECT ${output
        .map(
            (fieldId) =>
                `${grouped.has(fieldId) ? ref(fieldId) : 'NULL'} AS ${ref(
                    fieldId,
                )}`,
        )
        .join(', ')} FROM computed${toWhereSql(
        grouped,
        local.having ?? [],
    )} ORDER BY ${[...sortSql, FIRST].join(', ')}${limit}`;

    const derivedIds = new Set(derive.map(({ fieldId }) => fieldId));
    const computedIds = new Set(compute.map(({ fieldId }) => fieldId));
    return {
        sql,
        toColumns: (types) => {
            const ofType = (
                fieldId: FieldId,
                type: DimensionType | undefined,
            ): [FieldId, ResultColumn][] =>
                type ? [[fieldId, { reference: fieldId, type }]] : [];
            const toColumn = (fieldId: FieldId): [FieldId, ResultColumn][] => {
                if (binIds.has(fieldId)) {
                    return ofType(fieldId, DimensionType.STRING);
                }
                if (computedIds.has(fieldId) || derivedIds.has(fieldId)) {
                    return ofType(fieldId, types[fieldId]);
                }
                const metric = local.metrics.find(
                    (item) => item.fieldId === fieldId,
                );
                if (metric?.combine === 'aggregate') {
                    const isExtreme =
                        metric.aggregate === 'min' ||
                        metric.aggregate === 'max';
                    if (!isExtreme) return ofType(fieldId, metric.type);
                    // Min and max keep the type of what they read
                    if (derivedIds.has(metric.reads)) {
                        return ofType(fieldId, types[fieldId]);
                    }
                    return ofType(
                        fieldId,
                        declared(metric.reads)?.type ?? metric.type,
                    );
                }
                const column = declared(fieldId);
                return column ? [[fieldId, column]] : [];
            };
            return Object.fromEntries(output.flatMap(toColumn));
        },
    };
};

/** The tables a local step reads: its own fetch and those it joins. */
const getLocalTables = (
    local: LiveRegroupStep,
    rowsByNodeId: Record<QueryNodeId, LiveRows>,
): Record<QueryNodeId, LiveRows> =>
    Object.fromEntries(
        [local.reads, ...(local.joins ?? []).map(({ reads }) => reads)].map(
            (nodeId) => {
                const rows = rowsByNodeId[nodeId];
                if (!rows) {
                    throw new UnexpectedServerError(
                        `Live pipeline fetch "${nodeId}" returned no rows`,
                    );
                }
                return [nodeId, rows];
            },
        ),
    );

/** The field an `only` metric failed on, when it is what failed. */
const getOnlyFailure = (message: string) => {
    const index = message.indexOf(ONLY_ERROR);
    return index === -1 ? null : message.slice(index + ONLY_ERROR.length);
};

/**
 * Why the local step's query failed: an `only` metric over more than one
 * row is ours; otherwise custom SQL is, and each custom column runs alone,
 * the others empty, to name the one that can't.
 */
const toLocalStepError = async (
    error: unknown,
    local: LiveRegroupStep,
    tables: Record<QueryNodeId, LiveRows>,
    session: LiveSqlSession,
) => {
    const message = toLiveSqlErrorMessage(error);
    const only = getOnlyFailure(message);
    if (only !== null) {
        return new UnexpectedServerError(
            `Live regroup combined more than one row of "${only}", which can't be combined`,
        );
    }
    const custom = [...(local.derive ?? []), ...(local.compute ?? [])];
    if (custom.length === 0) {
        return new UnexpectedServerError(
            `Live local step query failed: ${message}`,
        );
    }
    // The other custom columns empty, so only `column`'s SQL can fail
    const alone = (column: LiveSqlColumn, columns: LiveSqlColumn[]) =>
        columns.map((item) =>
            item === column ? item : { ...item, sql: 'NULL' },
        );
    const failed = await custom.reduce<
        Promise<{ column: LiveSqlColumn; message: string } | null>
    >(async (found, column) => {
        const previous = await found;
        if (previous) return previous;
        const { sql } = compileLiveLocalStep(
            {
                ...local,
                derive: alone(column, local.derive ?? []),
                compute: alone(column, local.compute ?? []),
            },
            tables,
        );
        return session.run(sql).then(
            () => null,
            (columnError: unknown) => {
                const columnMessage = toLiveSqlErrorMessage(columnError);
                return getOnlyFailure(columnMessage) === null
                    ? { column, message: columnMessage }
                    : null;
            },
        );
    }, Promise.resolve(null));
    return refuseLiveQuery(
        'live_source.refused.custom_sql',
        failed
            ? `${failed.column.label} can't be computed from this live source's rows: ${failed.message}.`
            : `A custom field can't be computed from this live source's rows: ${message}.`,
    );
};

/**
 * Runs a regrouping local step as one DuckDB query over the rows of the
 * fetches it reads, in an in-memory database that can read nothing else.
 */
export const runLiveRegroup = async (
    local: LiveRegroupStep,
    rowsByNodeId: Record<QueryNodeId, LiveRows>,
): Promise<LiveRows> => {
    const tables = getLocalTables(local, rowsByNodeId);
    const compiled = compileLiveLocalStep(local, tables);
    return withLiveSql(tables, async (session) => {
        try {
            const result = await session.run(compiled.sql);
            return {
                rows: result.rows,
                columns: compiled.toColumns(result.types),
            };
        } catch (error) {
            throw await toLocalStepError(error, local, tables, session);
        }
    });
};
