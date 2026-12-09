import {
    DimensionType,
    getItemId,
    MetricType,
    type CompiledDimension,
    type CompiledMetric,
    type Explore,
    type FieldId,
    type FilterGroupItem,
    type MetricQuery,
} from '@lightdash/common';
import { getNarrowingFields, listsLiveRecords } from '../pipeline/plan';
import { isLiveMetricAdditive } from '../pipeline/regroupPlan';
import {
    LIVE_ROW_ORDINAL,
    toLiveSqlColumnRef as ref,
    toLiveSqlTypedRef,
} from '../pipeline/sql';
import { refuseLiveQuery } from '../query/refuse';
import {
    compileLqlSelect,
    compileLqlWhere,
    getLqlLocalAggregate,
    LIVE_SQL_SCHEMA,
    toLqlTableCount,
} from './compile';
import {
    findLqlField,
    getLqlFields,
    type LqlField,
    type LqlFields,
} from './fields';
import { parseLql, toLqlSql } from './parse';
import {
    LqlUnsupportedError,
    validateLqlSelect,
    type LqlBaseTable,
    type LqlExpression,
    type LqlSelect,
} from './tree';

/** The table the live query's rows load into before the local SQL runs. */
export const LIVE_SQL_FETCH_TABLE = '__live_fetch';
/** The live table's rows, one per row, when SQL reads them at row grain. */
const LIVE_SQL_ROWS_TABLE = '__live_rows';

/**
 * SQL on a live table that a metric query can't hold, split in two: the
 * live query the vendor answers, with permissions applied and work pushed
 * down, and the DuckDB SQL the local step runs over its rows.
 */
export type LiveSqlSplit = {
    metricQuery: MetricQuery;
    /**
     * The live query must return every row it matches, refusing past the
     * source's cap: the local SQL reads all of them. False only when the
     * SQL limits that query itself, so its first rows are the answer.
     */
    readsEveryRow: boolean;
    local: {
        /** Statements that shape the fetched rows, run first. */
        prepare: string[];
        /** The user's SQL, reading those rows instead of `live.<table>`. */
        sql: string;
        /** The field ids the live query returns, which the SQL reads even with no rows. */
        fieldIds: string[];
        /**
         * Rows fetched as groups, each turned back into as many rows as its
         * count says: the rows they add up to refuse past the source's cap.
         */
        expand?: { countColumn: string; maxRows: number; narrowBy: string[] };
    };
};

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const refuseSql = (label: string, message: string) =>
    refuseLiveQuery(
        'live_source.refused.sql',
        `Can't run this SQL on ${label}: ${message}.`,
    );

/** Every object node of a tree, each with its parent, depth first. */
const walk = (
    node: unknown,
    visit: (node: Json, parent: Json | unknown[] | null) => void,
    parent: Json | unknown[] | null = null,
): void => {
    if (Array.isArray(node)) {
        node.forEach((child) => walk(child, visit, node));
        return;
    }
    if (!isObject(node)) return;
    visit(node, parent);
    Object.values(node).forEach((child) => walk(child, visit, node));
};

const isLiveTable = (node: Json): node is Json & LqlBaseTable =>
    node.type === 'BASE_TABLE' &&
    typeof node.schema_name === 'string' &&
    node.schema_name.toLowerCase() === LIVE_SQL_SCHEMA;

/** A copy of `tree` with `from` replaced by `to`, compared by identity. */
const replaceNode = (tree: unknown, from: unknown, to: unknown): unknown => {
    if (tree === from) return to;
    if (Array.isArray(tree)) {
        return tree.map((child) => replaceNode(child, from, to));
    }
    if (!isObject(tree)) return tree;
    return Object.fromEntries(
        Object.entries(tree).map(([key, value]) => [
            key,
            replaceNode(value, from, to),
        ]),
    );
};

type Field = LqlField;

/** The visible field a column name reads, by plain name or field id; refuses a name joined tables share. */
const toFieldFinder =
    (fields: LqlFields, label: string) =>
    (name: string): Field | undefined => {
        try {
            return findLqlField(fields, name);
        } catch (e) {
            if (e instanceof LqlUnsupportedError) {
                throw refuseSql(label, e.message);
            }
            throw e;
        }
    };

/** How the local SQL reads a fetched column, typed as its field is. */
const toTypedRef = (field: Field): string => {
    if (field.fieldType === 'dimension') {
        return toLiveSqlTypedRef(getItemId(field), field.type);
    }
    switch (field.type) {
        case MetricType.STRING:
        case MetricType.MIN:
        case MetricType.MAX:
            return ref(getItemId(field));
        case MetricType.DATE:
            return toLiveSqlTypedRef(getItemId(field), DimensionType.DATE);
        case MetricType.TIMESTAMP:
            return toLiveSqlTypedRef(getItemId(field), DimensionType.TIMESTAMP);
        case MetricType.BOOLEAN:
            return toLiveSqlTypedRef(getItemId(field), DimensionType.BOOLEAN);
        default:
            return toLiveSqlTypedRef(getItemId(field), DimensionType.NUMBER);
    }
};

/** The SELECT reading `live.<table>` directly, as its FROM; null when a join or the like reads it. */
const findLiveSelect = (tree: unknown, table: Json): Json | null => {
    let found: Json | null = null;
    walk(tree, (node) => {
        if (node.type === 'SELECT_NODE' && node.from_table === table) {
            found = node;
        }
    });
    return found;
};

/**
 * What the query reads besides `live.<table>`: only its own CTEs. A table
 * function or another table would read past the rows Lightdash fetched.
 */
const assertReadsOnlyItsTable = (tree: unknown, label: string) => {
    const cteNames = new Set<string>();
    walk(tree, (node) => {
        if (isObject(node.cte_map) && Array.isArray(node.cte_map.map)) {
            node.cte_map.map.forEach((entry) => {
                if (isObject(entry) && typeof entry.key === 'string') {
                    cteNames.add(entry.key.toLowerCase());
                }
            });
        }
    });
    const liveTables: Json[] = [];
    walk(tree, (node) => {
        if (node.type === 'TABLE_FUNCTION') {
            throw refuseSql(
                label,
                "table functions aren't supported on live tables. Query the live table itself",
            );
        }
        if (node.type !== 'BASE_TABLE') return;
        if (isLiveTable(node)) {
            liveTables.push(node);
            return;
        }
        const name = String(node.table_name);
        if (node.schema_name !== '' || !cteNames.has(name.toLowerCase())) {
            throw refuseSql(
                label,
                `it reads ${[node.schema_name, name].filter(Boolean).join('.')}, which isn't a live table or a CTE of this query. SQL on a live table reads only that table and its own CTEs`,
            );
        }
    });
    const names = [
        ...new Set(liveTables.map(({ table_name: name }) => String(name))),
    ];
    if (names.length > 1) {
        throw refuseSql(
            label,
            `it reads more than one live table: ${names
                .map((name) => `${LIVE_SQL_SCHEMA}.${name}`)
                .join(' and ')}. Query each on its own`,
        );
    }
    if (liveTables.length !== 1) {
        throw refuseSql(
            label,
            `it reads ${LIVE_SQL_SCHEMA}.${names[0]} ${liveTables.length} times. Read it once, in a CTE, and query that`,
        );
    }
    return liveTables[0] as Json & LqlBaseTable;
};

/** The SELECT reading the live table, compiled as the metric query the vendor answers, or null. */
const compilePushedSelect = (
    select: Json,
    explore: Explore,
    maxRows: number,
) => {
    try {
        const compiled = toLqlTableCount(
            explore,
            compileLqlSelect(validateLqlSelect(select, 'live'), explore, {
                maxRows,
                listsRecords: (metricQuery) =>
                    listsLiveRecords(explore, metricQuery),
            }),
        );
        return getLqlLocalAggregate(explore, compiled.metricQuery) === null
            ? compiled
            : null;
    } catch (e) {
        if (e instanceof LqlUnsupportedError) return null;
        throw e;
    }
};

/** DuckDB SQL reading the live query's rows as columns named as SQL names them. */
const toFetchProjection = (
    fields: LqlFields,
    columns: { fieldId: string; name: string }[],
) =>
    `SELECT ${columns
        .map(({ fieldId, name }) => {
            const field = fields.byId.get(fieldId.toLowerCase());
            return `${field ? toTypedRef(field) : ref(fieldId)} AS ${ref(name)}`;
        })
        .join(
            ', ',
        )} FROM ${ref(LIVE_SQL_FETCH_TABLE)} ORDER BY ${LIVE_ROW_ORDINAL}`;

/**
 * The local step returning a whole live query's rows with its columns named
 * as its SQL names them, such as by their plain column names: DuckDB
 * renames the vendor's rows and computes nothing. Null when every column
 * keeps its field id and `always` is unset, so the rows are the result as
 * they are.
 */
export const getLiveSqlRename = (
    explore: Explore,
    columns: { fieldId: string; name: string }[],
    always = false,
): LiveSqlSplit['local'] | null =>
    !always && columns.every(({ fieldId, name }) => fieldId === name)
        ? null
        : {
              prepare: [],
              sql: toFetchProjection(getLqlFields(explore), columns),
              fieldIds: columns.map(({ fieldId }) => fieldId),
          };

/**
 * Whether a SELECT keeps only some of its rows, or computes across them, so
 * that a WHERE outside it filters other rows than the same WHERE inside it:
 * LIMIT, OFFSET, LIMIT PERCENT, DISTINCT ON, QUALIFY, window functions
 * anywhere in its columns, and grouping sets such as ROLLUP.
 */
const limitsItsRows = (select: Json): boolean => {
    const modifiers = (select.modifiers ?? []) as Json[];
    let hasWindow = false;
    walk(select.select_list, (node) => {
        if (node.class === 'WINDOW') hasWindow = true;
    });
    return (
        hasWindow ||
        Boolean(select.qualify) ||
        (Array.isArray(select.group_sets) && select.group_sets.length > 1) ||
        modifiers.some(
            (modifier) =>
                (modifier.type === 'LIMIT_MODIFIER' &&
                    (modifier.limit !== null || modifier.offset !== null)) ||
                modifier.type === 'LIMIT_PERCENT_MODIFIER' ||
                (modifier.type === 'DISTINCT_MODIFIER' &&
                    Array.isArray(modifier.distinct_on_targets) &&
                    modifier.distinct_on_targets.length > 0),
        )
    );
};

/** The last name part of every column reference under `node`, lower-cased. */
const getColumnNames = (node: unknown): string[] => {
    const names: string[] = [];
    walk(node, (each) => {
        if (each.class === 'COLUMN_REF' && Array.isArray(each.column_names)) {
            const parts = each.column_names as string[];
            names.push(parts[parts.length - 1].toLowerCase());
        }
    });
    return names;
};

const hasStar = (node: unknown) => {
    let star = false;
    walk(node, (each) => {
        if (each.class === 'STAR') star = true;
    });
    return star;
};

/** `a AND (b AND c)` as [a, b, c]. */
const getConjuncts = (node: LqlExpression): LqlExpression[] =>
    node.class === 'CONJUNCTION' && node.type === 'CONJUNCTION_AND'
        ? node.children.flatMap(getConjuncts)
        : [node];

const toNames = (list: unknown): string[] =>
    Array.isArray(list)
        ? list
              .filter((name): name is string => typeof name === 'string')
              .map((name) => name.toLowerCase())
        : [];

/**
 * Every name the totals that don't add up are read by anywhere in the query,
 * following them from the pushed SELECT through the SELECTs, CTEs and
 * subqueries that rename them: `users AS u`, `users + 0 AS u`, and column
 * lists such as `daily(day, u)`. Names aren't scoped to the SELECT that
 * gives them, so a column elsewhere sharing one counts too: refusing a SUM
 * that would have been right is the safe mistake.
 */
const followRenames = ({
    tree,
    pushed,
    pushedNames,
}: {
    tree: unknown;
    pushed: Json;
    pushedNames: Map<string, CompiledMetric>;
}): Map<string, CompiledMetric> => {
    const named = new Map(pushedNames);
    const selects: Json[] = [];
    // What gives a column list its columns, by position: [the list, the SELECT]
    const columnLists: [string[], unknown][] = [];
    const cteQueries = new Map<string, unknown>();
    walk(tree, (node) => {
        if (node.type === 'SELECT_NODE') selects.push(node);
        if (isObject(node.cte_map) && Array.isArray(node.cte_map.map)) {
            node.cte_map.map.forEach((entry) => {
                if (!isObject(entry) || !isObject(entry.value)) return;
                const { aliases, query } = entry.value;
                const source = isObject(query) ? query.node : null;
                cteQueries.set(String(entry.key).toLowerCase(), source);
                columnLists.push([toNames(aliases), source]);
            });
        }
    });
    walk(tree, (node) => {
        if (node.type === 'SUBQUERY' && isObject(node.subquery)) {
            columnLists.push([
                toNames(node.column_name_alias),
                node.subquery.node,
            ]);
        }
        if (node.type === 'BASE_TABLE') {
            columnLists.push([
                toNames(node.column_name_alias),
                cteQueries.get(String(node.table_name).toLowerCase()),
            ]);
        }
    });
    /** The total a column of a SELECT holds, if any. */
    const getTotal = (select: Json, item: Json): CompiledMetric | undefined => {
        if (select === pushed) {
            const [name] =
                item.class === 'COLUMN_REF' ? getColumnNames(item) : [];
            return pushedNames.get(
                (String(item.alias || '') || name || '').toLowerCase(),
            );
        }
        return getColumnNames(item)
            .map((name) => named.get(name))
            .find((metric) => metric !== undefined);
    };
    const [anyTotal] = pushedNames.values();
    let size = -1;
    while (size !== named.size) {
        size = named.size;
        selects
            .filter((select) => select !== pushed)
            .forEach((select) =>
                (select.select_list as Json[]).forEach((item) => {
                    const total = getTotal(select, item);
                    if (total && item.alias) {
                        named.set(String(item.alias).toLowerCase(), total);
                    }
                }),
            );
        columnLists.forEach(([names, source]) => {
            const items =
                isObject(source) &&
                source.type === 'SELECT_NODE' &&
                Array.isArray(source.select_list) &&
                !hasStar(source.select_list)
                    ? (source.select_list as Json[])
                    : null;
            names.forEach((name, index) => {
                // A list over `*` or a UNION can't be matched by position, so
                // each of its names may be a total
                const total = items
                    ? items[index] && getTotal(source as Json, items[index])
                    : anyTotal;
                if (total) named.set(name, total);
            });
        });
    }
    return named;
};

/**
 * Refuses SUM over a pushed column holding a total that doesn't add up,
 * such as a count of distinct users: summing it counts some twice.
 */
const assertSumsAddUp = ({
    tree,
    pushed,
    explore,
    findField,
}: {
    tree: unknown;
    pushed: Json;
    explore: Explore;
    findField: (name: string) => Field | undefined;
}) => {
    const pushedNames = new Map<string, CompiledMetric>();
    (pushed.select_list as Json[]).forEach((item) => {
        if (item.class !== 'COLUMN_REF') return;
        const names = item.column_names as string[];
        const field = findField(names[names.length - 1]);
        if (
            field?.fieldType === 'metric' &&
            !isLiveMetricAdditive(explore, field)
        ) {
            pushedNames.set(
                (String(item.alias) || names[names.length - 1]).toLowerCase(),
                field,
            );
        }
    });
    if (pushedNames.size === 0) return;
    const nonAdditive = followRenames({ tree, pushed, pushedNames });
    const [anyTotal] = pushedNames.values();
    // The pushed SELECT's own SUM over a total reads the total itself
    walk(replaceNode(tree, pushed, null), (node) => {
        if (
            (node.class !== 'FUNCTION' && node.class !== 'WINDOW') ||
            String(node.function_name).toLowerCase() !== 'sum' ||
            !Array.isArray(node.children)
        ) {
            return;
        }
        const metric =
            getColumnNames(node.children)
                .map((name) => nonAdditive.get(name))
                .find((each) => each !== undefined) ??
            // `SUM(COLUMNS(...))` picks its columns by pattern, totals included
            (hasStar(node.children) ? anyTotal : undefined);
        if (metric) {
            throw refuseLiveQuery(
                'live_source.refused.non_additive',
                `SUM adds up ${metric.label}, which doesn't add up across rows: rows can share what it counts. Select ${metric.label} at the grain you need instead.`,
            );
        }
    });
};

/**
 * The SELECT reading `live.<table>` with the WHERE conditions of the one
 * SELECT reading it in turn (as a CTE or a subquery) added to its own, when
 * they filter dimensions it passes through unchanged: filtering its rows
 * first gives the same rows, and the vendor reads only those. A condition
 * stays with DuckDB alone when the SELECT limits, windows or qualifies its
 * rows, when the condition reads anything else, or when no filter says it.
 */
const withOuterFilters = ({
    tree,
    liveSelect,
    table,
    explore,
    fields,
    findField,
}: {
    tree: unknown;
    liveSelect: Json;
    table: Json & LqlBaseTable;
    explore: Explore;
    fields: LqlFields;
    findField: (name: string) => Field | undefined;
}): Json => {
    const selectList = liveSelect.select_list as Json[];
    if (limitsItsRows(liveSelect)) return liveSelect;
    // The CTE it is, if any
    let cteName: string | null = null;
    walk(tree, (node) => {
        if (!isObject(node.cte_map) || !Array.isArray(node.cte_map.map)) {
            return;
        }
        node.cte_map.map.forEach((entry) => {
            if (
                isObject(entry) &&
                isObject(entry.value) &&
                isObject(entry.value.query) &&
                entry.value.query.node === liveSelect &&
                typeof entry.key === 'string'
            ) {
                cteName = entry.key.toLowerCase();
            }
        });
    });
    const isCteRef = (node: unknown) =>
        isObject(node) &&
        node.type === 'BASE_TABLE' &&
        !node.schema_name &&
        cteName !== null &&
        String(node.table_name).toLowerCase() === cteName;
    const isItself = (node: unknown) =>
        isObject(node) &&
        ((node.type === 'SUBQUERY' &&
            isObject(node.subquery) &&
            node.subquery.node === liveSelect) ||
            isCteRef(node));
    let references = 0;
    walk(tree, (node) => {
        if (isCteRef(node)) references += 1;
    });
    const readers: Json[] = [];
    walk(tree, (node) => {
        if (node.type === 'SELECT_NODE' && isItself(node.from_table)) {
            readers.push(node);
        }
    });
    if (readers.length !== 1 || (cteName !== null && references !== 1)) {
        return liveSelect;
    }
    const [reader] = readers;
    if (!reader.where_clause) return liveSelect;
    const readerTable = reader.from_table as Json;
    const qualifiers = new Set(
        [readerTable.alias, readerTable.table_name, cteName]
            .filter((name): name is string => typeof name === 'string')
            .map((name) => name.toLowerCase()),
    );
    // What each column it returns reads: a dimension, unchanged
    const isDimension = (name: string) =>
        findField(name)?.fieldType === 'dimension';
    const sources = new Map<string, string>();
    selectList.forEach((item) => {
        if (item.class === 'STAR' && !liveSelect.group_expressions) {
            fields.byId.forEach((field, name) => {
                if (field.fieldType === 'dimension') sources.set(name, name);
            });
        }
        if (item.class !== 'COLUMN_REF') return;
        const parts = item.column_names as string[];
        const source = parts[parts.length - 1].toLowerCase();
        if (!isDimension(source)) return;
        sources.set((String(item.alias || '') || source).toLowerCase(), source);
    });
    const toPushed = (conjunct: LqlExpression): LqlExpression | null => {
        let pushable = true;
        walk(conjunct, (node) => {
            if (
                node.class === 'SUBQUERY' ||
                node.class === 'WINDOW' ||
                node.class === 'STAR'
            ) {
                pushable = false;
            }
            if (node.class !== 'COLUMN_REF') return;
            const parts = (node.column_names as string[]).map((part) =>
                part.toLowerCase(),
            );
            const qualified =
                parts.length === 1 ||
                (parts.length === 2 && qualifiers.has(parts[0]));
            if (!qualified || !sources.has(parts[parts.length - 1])) {
                pushable = false;
            }
        });
        if (!pushable) return null;
        const rename = (node: unknown): unknown => {
            if (Array.isArray(node)) return node.map(rename);
            if (!isObject(node)) return node;
            if (node.class === 'COLUMN_REF') {
                const parts = node.column_names as string[];
                return {
                    ...node,
                    column_names: [
                        sources.get(parts[parts.length - 1].toLowerCase()),
                    ],
                };
            }
            return Object.fromEntries(
                Object.entries(node).map(([key, value]) => [
                    key,
                    rename(value),
                ]),
            );
        };
        const pushed = rename(conjunct) as LqlExpression;
        try {
            compileLqlWhere(pushed, explore, table);
            return pushed;
        } catch (e) {
            if (e instanceof LqlUnsupportedError) return null;
            throw e;
        }
    };
    const pushed = getConjuncts(reader.where_clause as LqlExpression)
        .map(toPushed)
        .filter((conjunct): conjunct is LqlExpression => conjunct !== null);
    if (pushed.length === 0) return liveSelect;
    const conjuncts = [
        ...(liveSelect.where_clause ? [liveSelect.where_clause] : []),
        ...pushed,
    ];
    return {
        ...liveSelect,
        where_clause:
            conjuncts.length === 1
                ? conjuncts[0]
                : {
                      class: 'CONJUNCTION',
                      type: 'CONJUNCTION_AND',
                      alias: '',
                      query_location: 0,
                      children: conjuncts,
                  },
    };
};

/**
 * Splits SQL on one live table between the vendor and DuckDB. The SELECT
 * reading `live.<table>` runs as a live query when it is one: fields,
 * WHERE filters, GROUP BY, HAVING, ORDER BY and LIMIT, with totals the
 * source computes. Otherwise the vendor sends the table's rows: the
 * fields the query reads, grouped and counted with the table's Count,
 * which the local step turns back into one row each, filtered by the
 * WHERE conditions a filter can say. Either way DuckDB runs the rest of
 * the SQL over those rows. Rows are never sampled: past the source's cap
 * the query refuses.
 */
export const splitLiveSql = async ({
    tree: input,
    explore,
    label,
    maxRows,
}: {
    /** The query's parse tree, `json_serialize_sql`'s shape. */
    tree: unknown;
    /** The live table's explore, as the user may see it. */
    explore: Explore;
    /** What the user calls the source, for refusals. */
    label: string;
    maxRows: number;
}): Promise<LiveSqlSplit> => {
    if (
        !isObject(input) ||
        !Array.isArray(input.statements) ||
        input.statements.length !== 1
    ) {
        throw refuseSql(label, 'run one query at a time');
    }
    const table = assertReadsOnlyItsTable(input, label);
    const fields = getLqlFields(explore);
    const findField = toFieldFinder(fields, label);
    const readSelect = findLiveSelect(input, table);
    const liveSelect =
        readSelect &&
        withOuterFilters({
            tree: input,
            liveSelect: readSelect,
            table,
            explore,
            fields,
            findField,
        });
    const tree =
        readSelect && liveSelect !== readSelect
            ? replaceNode(input, readSelect, liveSelect)
            : input;
    const pushed =
        liveSelect && compilePushedSelect(liveSelect, explore, maxRows);

    if (liveSelect && pushed) {
        assertSumsAddUp({ tree, pushed: liveSelect, explore, findField });
        const rows = (
            (await parseLql(toFetchProjection(fields, pushed.columns))) as {
                statements: { node: unknown }[];
            }
        ).statements[0].node;
        return {
            metricQuery: pushed.metricQuery,
            readsEveryRow: pushed.readsEveryRow,
            local: {
                prepare: [],
                sql: await toLqlSql(replaceNode(tree, liveSelect, rows)),
                fieldIds: pushed.columns.map(({ fieldId }) => fieldId),
            },
        };
    }

    // Row grain: the fields the query reads, one row each
    const scope = liveSelect ?? tree;
    const read = new Set(getColumnNames(scope));
    const metric = [...read]
        .map(findField)
        .find((field) => field?.fieldType === 'metric');
    if (metric !== undefined) {
        throw refuseSql(
            label,
            `${metric.label} is a total ${label} computes over a group of rows, so the SELECT reading it from ${LIVE_SQL_SCHEMA}.${explore.name} can only select fields, filter, group and sort: read it in a CTE, and compute the rest over that`,
        );
    }
    // Each column the SQL reads, under the names it reads it by
    const namesByFieldId = new Map<string, string[]>();
    read.forEach((name) => {
        const field = findField(name);
        if (!field) return;
        const fieldId = getItemId(field);
        namesByFieldId.set(fieldId, [
            ...(namesByFieldId.get(fieldId) ?? []),
            name,
        ]);
    });
    const star = hasStar(scope);
    const dimensions = [...fields.byId.values()].filter(
        (field): field is CompiledDimension =>
            field.fieldType === 'dimension' &&
            ((star && field.table === explore.baseTable) ||
                namesByFieldId.has(getItemId(field))),
    );
    const where: FilterGroupItem[] =
        liveSelect && liveSelect.where_clause
            ? getConjuncts(liveSelect.where_clause as LqlExpression).flatMap(
                  (conjunct) => {
                      // A condition no filter says stays with DuckDB alone
                      try {
                          return [
                              compileLqlWhere(
                                  conjunct,
                                  explore,
                                  table as LqlBaseTable,
                              ),
                          ];
                      } catch (e) {
                          if (e instanceof LqlUnsupportedError) return [];
                          throw e;
                      }
                  },
              )
            : [];
    // Each column under every name the SQL reads it by; `*` reads plain names
    const columns = dimensions.flatMap((dimension) => {
        const fieldId = getItemId(dimension);
        const names = new Set(namesByFieldId.get(fieldId));
        if (star && dimension.table === explore.baseTable) {
            names.add(dimension.name);
        }
        if (names.size === 0) names.add(fieldId);
        return [...names].map(
            (name) => `${toTypedRef(dimension)} AS ${ref(name)}`,
        );
    });
    const rowsTable = {
        ...table,
        schema_name: '',
        table_name: LIVE_SQL_ROWS_TABLE,
        alias: table.alias || table.table_name,
    };
    const listing: MetricQuery = {
        exploreName: explore.name,
        dimensions: dimensions.map(getItemId),
        metrics: [],
        filters:
            where.length > 0
                ? { dimensions: { id: 'lql_where', and: where } }
                : {},
        sorts: [],
        limit: maxRows,
        tableCalculations: [],
        additionalMetrics: [],
    };
    // A vendor listing its records sends one row each, so nothing counts them
    if (dimensions.length > 0 && listsLiveRecords(explore, listing)) {
        return {
            metricQuery: listing,
            readsEveryRow: true,
            local: {
                prepare: [
                    `CREATE TABLE ${ref(LIVE_SQL_ROWS_TABLE)} AS SELECT ${columns.join(
                        ', ',
                    )} FROM ${ref(LIVE_SQL_FETCH_TABLE)} ORDER BY ${LIVE_ROW_ORDINAL}`,
                ],
                fieldIds: listing.dimensions,
                sql: await toLqlSql(replaceNode(tree, table, rowsTable)),
            },
        };
    }
    const counts = Object.values(
        explore.tables[explore.baseTable]?.metrics ?? {},
    ).filter(({ type }) => type === MetricType.COUNT);
    // Its Count, or else its one count of rows (PostHog's Events)
    const count =
        counts.find(({ name }) => name === 'count') ??
        (counts.length === 1 ? counts[0] : undefined);
    if (!count) {
        throw refuseSql(
            label,
            `${explore.label} has no Count to read its rows with. Select its metrics, or add a Count to its model`,
        );
    }
    const countId = getItemId(count);
    return {
        metricQuery: { ...listing, metrics: [countId] },
        readsEveryRow: true,
        local: {
            // Each group of identical rows back to as many rows as it counts
            prepare: [
                `CREATE TABLE ${ref(LIVE_SQL_ROWS_TABLE)} AS SELECT ${
                    columns.length > 0
                        ? columns.join(', ')
                        : `${LIVE_ROW_ORDINAL}`
                } FROM ${ref(LIVE_SQL_FETCH_TABLE)}, range(COALESCE(TRY_CAST(${ref(
                    countId,
                )} AS BIGINT), 0)) ORDER BY ${LIVE_ROW_ORDINAL}`,
            ],
            fieldIds: [...dimensions.map(getItemId), countId],
            expand: {
                countColumn: countId,
                maxRows,
                narrowBy: getNarrowingFields(explore, explore.baseTable, []),
            },
            sql: await toLqlSql(replaceNode(tree, table, rowsTable)),
        },
    };
};
