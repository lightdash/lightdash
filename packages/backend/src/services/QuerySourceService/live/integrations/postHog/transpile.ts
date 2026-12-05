import {
    getItemId,
    type CompiledDimension,
    type WarehouseSqlBuilder,
} from '@lightdash/common';
import { LIVE_SQL_SCHEMA } from '../../lql/compile';
import { type LqlDialect } from '../../lql/translate';
import {
    getLqlColumnRefs,
    getLqlConstantValue,
    type LqlConstant,
    type LqlFunction,
} from '../../lql/tree';
import { getApiName, getLiveExplore } from '../../sdk';
import { type LiveTranspileArgs } from '../../types';
import { HOGQL_DIALECT } from './lql';

/**
 * LQL straight to HogQL, for SQL a metric query can't hold: window
 * functions, and expressions over a table's rows. The query runs over a
 * subquery of the dimensions it reads, which holds the table's row filter
 * and default date range, so nothing it writes can read past them.
 *
 * Only what HogQL runs the way DuckDB means it translates: operators and
 * functions as `HOGQL_DIALECT` writes them, so stored YAML fields and
 * queries share one semantics grid. Anything else (an unknown node, a
 * function whose NULLs, rounding or defaults differ) returns undefined and
 * the planner tries its next strategy.
 */

/** A part of the query HogQL can't run as LQL means it. */
class NotTranspilable extends Error {}

const fail = (): never => {
    throw new NotTranspilable();
};

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const asObject = (value: unknown): Json => (isObject(value) ? value : fail());

const asList = (value: unknown): unknown[] =>
    Array.isArray(value) ? value : fail();

/** A field that must hold its "nothing set" value for the node to translate. */
const expectEmpty = (node: Json, keys: string[]) => {
    keys.forEach((key) => {
        const value = node[key];
        if (
            value !== undefined &&
            value !== null &&
            value !== false &&
            value !== '' &&
            !(Array.isArray(value) && value.length === 0)
        ) {
            fail();
        }
    });
};

const COMPARISONS: Record<string, string> = {
    COMPARE_EQUAL: '=',
    COMPARE_NOTEQUAL: '!=',
    COMPARE_LESSTHAN: '<',
    COMPARE_GREATERTHAN: '>',
    COMPARE_LESSTHANOREQUALTO: '<=',
    COMPARE_GREATERTHANOREQUALTO: '>=',
};

/** DuckDB's other names for a function the dialect writes. */
const ALIASES: Record<string, string> = {
    lcase: 'lower',
    ucase: 'upper',
    ceiling: 'ceil',
    mean: 'avg',
};

/**
 * Functions beyond the dialect that HogQL runs as DuckDB does: floor and
 * ceil keep their argument's type in both. Left out on purpose: round
 * (ties differ), casts to integers (DuckDB rounds, ClickHouse truncates),
 * lag and lead (ClickHouse defaults to 0 or '' rather than NULL).
 */
const SCALARS: LqlDialect['functions'] = {
    floor: (args) => (args.length === 1 ? `floor(${args[0]})` : undefined),
    ceil: (args) => (args.length === 1 ? `ceil(${args[0]})` : undefined),
};

/**
 * Aggregates over a set that never is empty: a window frame, which holds
 * its own row, or a GROUP BY group. Over no rows ClickHouse sums to 0 and
 * averages to nan where DuckDB gives NULL, so a query aggregating without
 * GROUP BY doesn't translate.
 */
const AGGREGATES: Record<string, string> = {
    sum: 'sum',
    avg: 'avg',
    min: 'min',
    max: 'max',
};

const RANKINGS: Record<string, string> = {
    WINDOW_ROW_NUMBER: 'row_number',
    WINDOW_RANK: 'rank',
    WINDOW_RANK_DENSE: 'dense_rank',
};

type Scope = {
    quote: (name: string) => string;
    builder: WarehouseSqlBuilder;
    /** The FROM table's names, either of which may qualify a column. */
    tableNames: Set<string>;
    /** Readable dimensions by lower-cased field id. */
    dimensions: Map<string, CompiledDimension>;
    /** Output names of the SELECT list, lower-cased. */
    aliases: Set<string>;
    /** Dimensions the query reads, by field id. */
    read: Set<string>;
    /** The query has a GROUP BY, so no group it aggregates is empty. */
    grouped: boolean;
};

const toConstant = (node: Json, scope: Scope): string => {
    const value = getLqlConstantValue(node as LqlConstant);
    if (value === null) return 'NULL';
    if (typeof value === 'string') {
        return `'${scope.builder.escapeString(value)}'`;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        return String(value);
    }
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    return fail();
};

const toColumn = (node: Json, scope: Scope): string => {
    const names = asList(node.column_names).map((name) =>
        typeof name === 'string' ? name.toLowerCase() : fail(),
    );
    if (names.length === 2 && !scope.tableNames.has(names[0])) fail();
    if (names.length < 1 || names.length > 2) fail();
    const name = names[names.length - 1];
    if (names.length === 1 && scope.aliases.has(name)) {
        return scope.quote(name);
    }
    const dimension = scope.dimensions.get(name) ?? fail();
    const fieldId = getItemId(dimension);
    scope.read.add(fieldId);
    return scope.quote(fieldId);
};

/** NULL ordering is written out: the two engines' defaults aren't a contract. */
const toOrder = (order: unknown, scope: Scope, toExpression: Translate) => {
    const { type, null_order: nullOrder, expression } = asObject(order);
    const direction =
        // eslint-disable-next-line no-nested-ternary
        type === 'DESCENDING' ? 'DESC' : type === 'ASCENDING' ? 'ASC' : null;
    const nulls = nullOrder === 'NULLS FIRST' ? 'NULLS FIRST' : 'NULLS LAST';
    if (
        !['ASCENDING', 'DESCENDING', 'ORDER_DEFAULT'].includes(String(type)) ||
        !['ORDER_DEFAULT', 'NULLS FIRST', 'NULLS LAST'].includes(
            String(nullOrder),
        )
    ) {
        fail();
    }
    return `${toExpression(expression, scope)} ${direction ?? 'ASC'} ${nulls}`;
};

type Translate = (node: unknown, scope: Scope) => string;

const toWindow = (node: Json, scope: Scope, toExpression: Translate) => {
    expectEmpty(node, [
        'start_expr',
        'end_expr',
        'offset_expr',
        'default_expr',
        'ignore_nulls',
        'filter_expr',
        'distinct',
        'arg_orders',
        'schema',
        'catalog',
    ]);
    if (node.exclude_clause !== 'NO_OTHER') fail();
    const type = String(node.type);
    const children = asList(node.children);
    const call = (() => {
        const ranking = RANKINGS[type];
        if (ranking) return children.length === 0 ? `${ranking}()` : fail();
        if (type !== 'WINDOW_AGGREGATE') return fail();
        const name = String(node.function_name).toLowerCase();
        // COUNT(*) OVER reads as count with no argument
        if (
            (name === 'count_star' || name === 'count') &&
            children.length === 0
        ) {
            return 'count()';
        }
        const aggregate =
            name === 'count' ? 'count' : AGGREGATES[ALIASES[name] ?? name];
        if (!aggregate || children.length !== 1) fail();
        return `${aggregate}(${toExpression(children[0], scope)})`;
    })();
    const partitions = asList(node.partitions).map((partition) =>
        toExpression(partition, scope),
    );
    const orders = asList(node.orders).map((order) =>
        toOrder(order, scope, toExpression),
    );
    // The default frame reads the same rows in both engines
    const frame = (() => {
        if (node.start !== 'UNBOUNDED_PRECEDING') return fail();
        switch (node.end) {
            case 'CURRENT_ROW_RANGE':
                return '';
            case 'CURRENT_ROW_ROWS':
                return ' ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW';
            case 'UNBOUNDED_FOLLOWING':
                return ' ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING';
            default:
                return fail();
        }
    })();
    const over = [
        ...(partitions.length > 0
            ? [`PARTITION BY ${partitions.join(', ')}`]
            : []),
        ...(orders.length > 0 ? [`ORDER BY ${orders.join(', ')}`] : []),
    ].join(' ');
    return `${call} OVER (${over}${frame})`;
};

const toFunction = (node: Json, scope: Scope, toExpression: Translate) => {
    expectEmpty(node, ['filter', 'export_state', 'schema', 'catalog']);
    const orderBys = asObject(node.order_bys);
    if (asList(orderBys.orders).length > 0) fail();
    const lowered = String(node.function_name).toLowerCase();
    const name = ALIASES[lowered] ?? lowered;
    const args = asList(node.children).map((child) =>
        toExpression(child, scope),
    );
    const aggregate = AGGREGATES[name];
    if (aggregate && node.distinct !== true) {
        return scope.grouped && args.length === 1
            ? `${aggregate}(${args[0]})`
            : fail();
    }
    // COUNT(DISTINCT x) is the one distinct aggregate both count alike
    const key = node.distinct === true ? `${name} distinct` : name;
    const write = HOGQL_DIALECT.functions[key] ?? SCALARS[key];
    const written = write?.(args, node as unknown as LqlFunction) ?? fail();
    return node.is_operator === true ? `(${written})` : written;
};

/** A constant of a type, written as HogQL reads that type. */
const toCast = (node: Json, scope: Scope) => {
    const child = asObject(node.child);
    const castType = asObject(node.cast_type);
    if (child.class !== 'CONSTANT') return fail();
    const value = getLqlConstantValue(child as LqlConstant);
    if (typeof value !== 'string') return fail();
    const literal = `'${scope.builder.escapeString(value)}'`;
    switch (castType.id) {
        case 'DATE':
            return `toDate(${literal})`;
        case 'TIMESTAMP':
            return `toDateTime(${literal})`;
        case 'VARCHAR':
            return literal;
        default:
            return fail();
    }
};

const toExpression: Translate = (value, scope) => {
    const node = asObject(value);
    switch (node.class) {
        case 'COLUMN_REF':
            return toColumn(node, scope);
        case 'CONSTANT':
            return toConstant(node, scope);
        case 'CAST':
            return toCast(node, scope);
        case 'FUNCTION':
            return toFunction(node, scope, toExpression);
        case 'WINDOW':
            return toWindow(node, scope, toExpression);
        case 'COMPARISON': {
            const operator = COMPARISONS[String(node.type)] ?? fail();
            return `(${toExpression(node.left, scope)} ${operator} ${toExpression(node.right, scope)})`;
        }
        case 'CONJUNCTION': {
            const joiner =
                // eslint-disable-next-line no-nested-ternary
                node.type === 'CONJUNCTION_AND'
                    ? ' AND '
                    : node.type === 'CONJUNCTION_OR'
                      ? ' OR '
                      : fail();
            return `(${asList(node.children)
                .map((child) => toExpression(child, scope))
                .join(joiner)})`;
        }
        case 'OPERATOR': {
            const children = asList(node.children);
            const [first, ...rest] = children.map((child) =>
                toExpression(child, scope),
            );
            switch (node.type) {
                case 'OPERATOR_NOT':
                    return `(NOT ${first})`;
                case 'OPERATOR_IS_NULL':
                    return `(${first} IS NULL)`;
                case 'OPERATOR_IS_NOT_NULL':
                    return `(${first} IS NOT NULL)`;
                case 'OPERATOR_COALESCE':
                    return `coalesce(${[first, ...rest].join(', ')})`;
                case 'COMPARE_IN':
                case 'COMPARE_NOT_IN': {
                    // A NULL in the list means something else in ClickHouse
                    const list = children.slice(1).map(asObject);
                    if (
                        list.some(
                            (item) =>
                                item.class !== 'CONSTANT' ||
                                getLqlConstantValue(item as LqlConstant) ===
                                    null,
                        )
                    ) {
                        return fail();
                    }
                    const operator =
                        node.type === 'COMPARE_IN' ? 'IN' : 'NOT IN';
                    return `(${first} ${operator} (${rest.join(', ')}))`;
                }
                default:
                    return fail();
            }
        }
        case 'BETWEEN':
            return `(${toExpression(node.input, scope)} BETWEEN ${toExpression(node.lower, scope)} AND ${toExpression(node.upper, scope)})`;
        case 'CASE': {
            const checks = asList(node.case_checks).map((check) => {
                const { when_expr: when, then_expr: then } = asObject(check);
                return `WHEN ${toExpression(when, scope)} THEN ${toExpression(then, scope)}`;
            });
            return `(CASE ${checks.join(' ')} ELSE ${toExpression(node.else_expr, scope)} END)`;
        }
        default:
            return fail();
    }
};

const SELECT_KEYS = new Set([
    'type',
    'modifiers',
    'cte_map',
    'select_list',
    'from_table',
    'where_clause',
    'group_expressions',
    'group_sets',
    'aggregate_handling',
    'having',
    'sample',
    'qualify',
]);

/** The one SELECT of the tree, reading one live table, with nothing HogQL lacks. */
const getSelect = (tree: unknown, explore: LiveTranspileArgs['explore']) => {
    const statements = asList(asObject(tree).statements);
    if (statements.length !== 1) fail();
    const statement = asObject(statements[0]);
    expectEmpty(statement, ['named_param_map']);
    const select = asObject(statement.node);
    if (select.type !== 'SELECT_NODE') fail();
    if (Object.keys(select).some((key) => !SELECT_KEYS.has(key))) fail();
    expectEmpty(select, ['sample', 'qualify']);
    if (asList(asObject(select.cte_map).map).length > 0) fail();
    if (select.aggregate_handling !== 'STANDARD_HANDLING') fail();
    const from = asObject(select.from_table);
    expectEmpty(from, ['sample', 'column_name_alias', 'at_clause']);
    if (
        from.type !== 'BASE_TABLE' ||
        String(from.schema_name).toLowerCase() !== LIVE_SQL_SCHEMA ||
        String(from.table_name).toLowerCase() !== explore.name.toLowerCase() ||
        (from.catalog_name !== '' && from.catalog_name !== undefined)
    ) {
        fail();
    }
    // GROUP BY lists its expressions once, as one grouping set
    const groups = asList(select.group_expressions);
    const sets = asList(select.group_sets);
    const plainGrouping =
        groups.length === 0
            ? sets.length === 0
            : sets.length === 1 &&
              asList(sets[0]).length === groups.length &&
              asList(sets[0]).every((index, i) => index === i);
    if (!plainGrouping) fail();
    return { select, from, groups };
};

/**
 * Without a WHERE on the event time (or a date, week or month of it), the
 * query reads the last `defaultDays`, as the explorer's queries do.
 */
const getDefaultDateRange = ({
    apiSource,
    explore,
    whereReads,
    scope,
    now,
}: {
    apiSource: ReturnType<typeof getLiveExplore>;
    explore: LiveTranspileArgs['explore'];
    whereReads: string[];
    scope: Scope;
    now: Date;
}): string[] => {
    const { dateRange } = apiSource;
    if (!dateRange) return [];
    const timestamp = getApiName(apiSource, dateRange.fieldId);
    const isDateFiltered = whereReads.some((name) => {
        const dimension = scope.dimensions.get(name);
        if (!dimension) return false;
        const fieldId = getItemId(dimension);
        return (
            Object.hasOwn(apiSource.fields, fieldId) &&
            getApiName(apiSource, fieldId) === timestamp
        );
    });
    if (isDateFiltered) return [];
    const dimension =
        scope.dimensions.get(dateRange.fieldId.toLowerCase()) ??
        Object.values(explore.tables[explore.baseTable].dimensions).find(
            (each) => getItemId(each) === dateRange.fieldId,
        );
    // A table whose date the user can't see can't be bounded by it
    if (!dimension) return fail();
    const day = (date: Date) => date.toISOString().slice(0, 10);
    const from = new Date(now.getTime() - dateRange.defaultDays * 86_400_000);
    return [
        `toDate(${dimension.compiledSql}) >= '${day(from)}'`,
        `toDate(${dimension.compiledSql}) <= '${day(now)}'`,
    ];
};

/**
 * LQL as one HogQL query: the user's SELECT over a subquery of the
 * dimensions it reads, from the table, under its row filter and, without a
 * date filter of the user's, the default date range. Undefined when part
 * of it doesn't translate.
 */
export const transpilePostHogSql = (
    { tree, explore, rowFilter, now }: LiveTranspileArgs,
    builder: WarehouseSqlBuilder,
): string | undefined => {
    try {
        const { select, from, groups } = getSelect(tree, explore);
        const apiSource = getLiveExplore(explore);
        const table = explore.tables[explore.baseTable];
        const q = builder.getFieldQuoteChar();
        const scope: Scope = {
            quote: (name) => `${q}${name}${q}`,
            builder,
            tableNames: new Set(
                [String(from.table_name), String(from.alias)]
                    .filter((name) => name !== '')
                    .map((name) => name.toLowerCase()),
            ),
            dimensions: new Map(
                Object.values(table.dimensions).map((dimension) => [
                    getItemId(dimension).toLowerCase(),
                    dimension,
                ]),
            ),
            aliases: new Set(),
            read: new Set(),
            grouped: groups.length > 0,
        };
        const selectList = asList(select.select_list).map(asObject);
        // DuckDB reads a name as the table's column before the SELECT's
        // alias, ClickHouse the other way round: a clash would change it
        selectList.forEach((item, index) => {
            const alias = String(item.alias ?? '').toLowerCase();
            if (alias === '') return;
            const isSameColumn =
                item.class === 'COLUMN_REF' &&
                asList(item.column_names).at(-1)?.toString().toLowerCase() ===
                    alias;
            if (scope.dimensions.has(alias) && !isSameColumn) fail();
            if (
                selectList.findIndex((other) => other.alias === item.alias) !==
                index
            ) {
                fail();
            }
        });
        const outputs = selectList.map((item, index) => {
            if (item.class === 'STAR') return fail();
            const expression = toExpression(item, scope);
            const alias = String(item.alias ?? '');
            const name =
                alias ||
                (item.class === 'COLUMN_REF'
                    ? String(asList(item.column_names).at(-1)).toLowerCase()
                    : `column${index + 1}`);
            return { expression, name };
        });
        selectList.forEach(({ alias }) => {
            if (alias) scope.aliases.add(String(alias).toLowerCase());
        });
        const where =
            select.where_clause === null || select.where_clause === undefined
                ? undefined
                : toExpression(select.where_clause, scope);
        // GROUP BY 1 groups by the first output's expression
        const groupBy = groups.map((group) => {
            const node = asObject(group);
            if (node.class !== 'CONSTANT') return toExpression(group, scope);
            const position = getLqlConstantValue(node as LqlConstant);
            const output =
                typeof position === 'number'
                    ? outputs[position - 1]
                    : undefined;
            return output?.expression ?? fail();
        });
        const having =
            select.having === null || select.having === undefined
                ? undefined
                : toExpression(select.having, scope);
        let distinct = false;
        let limit: number | undefined;
        const orderBy: string[] = [];
        asList(select.modifiers).forEach((value) => {
            const modifier = asObject(value);
            switch (modifier.type) {
                case 'DISTINCT_MODIFIER':
                    if (asList(modifier.distinct_on_targets).length > 0) {
                        fail();
                    }
                    distinct = true;
                    break;
                case 'LIMIT_MODIFIER': {
                    expectEmpty(modifier, ['offset']);
                    const node = asObject(modifier.limit);
                    const count =
                        node.class === 'CONSTANT'
                            ? getLqlConstantValue(node as LqlConstant)
                            : undefined;
                    if (
                        typeof count !== 'number' ||
                        !Number.isInteger(count) ||
                        count < 0
                    ) {
                        fail();
                    }
                    limit = count as number;
                    break;
                }
                case 'ORDER_MODIFIER':
                    asList(modifier.orders).forEach((order) => {
                        const { expression } = asObject(order);
                        const node = asObject(expression);
                        // ORDER BY 2 is the second output, by name
                        const position =
                            node.class === 'CONSTANT'
                                ? getLqlConstantValue(node as LqlConstant)
                                : undefined;
                        if (position !== undefined) {
                            const output =
                                typeof position === 'number'
                                    ? outputs[position - 1]
                                    : undefined;
                            if (!output) fail();
                            orderBy.push(
                                toOrder(
                                    {
                                        ...asObject(order),
                                        expression: {
                                            class: 'COLUMN_REF',
                                            column_names: [output!.name],
                                        },
                                    },
                                    {
                                        ...scope,
                                        aliases: new Set([
                                            ...scope.aliases,
                                            output!.name,
                                        ]),
                                    },
                                    toExpression,
                                ),
                            );
                            return;
                        }
                        orderBy.push(toOrder(order, scope, toExpression));
                    });
                    break;
                default:
                    fail();
            }
        });

        const read = [...scope.read];
        const dimensionsRead = read.map((fieldId) =>
            scope.dimensions.get(fieldId.toLowerCase())!,
        );
        // Field SQL that still names a user attribute or parameter isn't filled in here
        if (
            dimensionsRead.some(({ compiledSql }) => compiledSql.includes('${'))
        ) {
            fail();
        }
        const conditions = [
            ...(rowFilter ? [`(${rowFilter})`] : []),
            ...getDefaultDateRange({
                apiSource,
                explore,
                whereReads: getLqlColumnRefs(select.where_clause ?? null).map(
                    ({ column_names: names }) =>
                        names[names.length - 1].toLowerCase(),
                ),
                scope,
                now,
            }),
        ];
        const rows = [
            `SELECT ${
                dimensionsRead.length > 0
                    ? dimensionsRead
                          .map(
                              (dimension) =>
                                  `${dimension.compiledSql} AS ${scope.quote(getItemId(dimension))}`,
                          )
                          .join(', ')
                    : '1 AS _row'
            }`,
            `FROM ${table.sqlTable} AS ${scope.quote(explore.baseTable)}`,
            ...(conditions.length > 0
                ? [`WHERE ${conditions.join(' AND ')}`]
                : []),
        ].join('\n');
        return [
            `SELECT ${distinct ? 'DISTINCT ' : ''}${outputs
                .map(
                    ({ expression, name }) =>
                        `${expression} AS ${scope.quote(name)}`,
                )
                .join(', ')}`,
            `FROM (\n${rows}\n) AS live_rows`,
            ...(where ? [`WHERE ${where}`] : []),
            ...(groupBy.length > 0 ? [`GROUP BY ${groupBy.join(', ')}`] : []),
            ...(having ? [`HAVING ${having}`] : []),
            ...(orderBy.length > 0 ? [`ORDER BY ${orderBy.join(', ')}`] : []),
            ...(limit !== undefined ? [`LIMIT ${limit}`] : []),
        ].join('\n');
    } catch (error) {
        if (error instanceof NotTranspilable) return undefined;
        throw error;
    }
};
