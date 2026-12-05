/**
 * The subset of DuckDB's parse tree (`json_serialize_sql`) Lightdash reads.
 * These types describe DuckDB's own JSON; there is no tree of our own.
 * `validateLqlStatement` checks a parsed tree against them field by field:
 * a node type, or a field, it doesn't list refuses, so a DuckDB upgrade
 * that changes the shape fails loudly instead of dropping a clause. The
 * golden tests in `tree.test.ts` pin the shape.
 */

type LqlNodeBase = { alias: string; query_location: number };

export type LqlColumnRef = LqlNodeBase & {
    class: 'COLUMN_REF';
    type: 'COLUMN_REF';
    column_names: string[];
};

export type LqlTypeInfo = null | {
    type: 'DECIMAL_TYPE_INFO';
    alias: string;
    extension_info: null;
    width: number;
    scale: number;
};

export type LqlLogicalType = { id: string; type_info: LqlTypeInfo };

export type LqlConstant = LqlNodeBase & {
    class: 'CONSTANT';
    type: 'VALUE_CONSTANT';
    value: { type: LqlLogicalType; is_null: boolean; value?: unknown };
};

export type LqlFunction = LqlNodeBase & {
    class: 'FUNCTION';
    type: 'FUNCTION';
    function_name: string;
    children: LqlExpression[];
    distinct: boolean;
    is_operator: boolean;
};

export type LqlComparisonType =
    | 'COMPARE_EQUAL'
    | 'COMPARE_NOTEQUAL'
    | 'COMPARE_LESSTHAN'
    | 'COMPARE_GREATERTHAN'
    | 'COMPARE_LESSTHANOREQUALTO'
    | 'COMPARE_GREATERTHANOREQUALTO'
    | 'COMPARE_DISTINCT_FROM'
    | 'COMPARE_NOT_DISTINCT_FROM';

export type LqlComparison = LqlNodeBase & {
    class: 'COMPARISON';
    type: LqlComparisonType;
    left: LqlExpression;
    right: LqlExpression;
};

export type LqlConjunction = LqlNodeBase & {
    class: 'CONJUNCTION';
    type: 'CONJUNCTION_AND' | 'CONJUNCTION_OR';
    children: LqlExpression[];
};

export type LqlOperatorType =
    | 'OPERATOR_NOT'
    | 'OPERATOR_IS_NULL'
    | 'OPERATOR_IS_NOT_NULL'
    | 'COMPARE_IN'
    | 'COMPARE_NOT_IN'
    | 'OPERATOR_COALESCE';

export type LqlOperator = LqlNodeBase & {
    class: 'OPERATOR';
    type: LqlOperatorType;
    children: LqlExpression[];
};

export type LqlBetween = LqlNodeBase & {
    class: 'BETWEEN';
    type: 'COMPARE_BETWEEN';
    input: LqlExpression;
    lower: LqlExpression;
    upper: LqlExpression;
};

export type LqlCast = LqlNodeBase & {
    class: 'CAST';
    type: 'OPERATOR_CAST';
    child: LqlExpression;
    cast_type: LqlLogicalType;
};

export type LqlCase = LqlNodeBase & {
    class: 'CASE';
    type: 'CASE_EXPR';
    case_checks: { when_expr: LqlExpression; then_expr: LqlExpression }[];
    else_expr: LqlExpression;
};

/** `*` or `t.*`, with none of DuckDB's EXCLUDE, REPLACE or COLUMNS forms. */
export type LqlStar = LqlNodeBase & {
    class: 'STAR';
    type: 'STAR';
    relation_name: string;
};

export type LqlExpression =
    | LqlColumnRef
    | LqlConstant
    | LqlFunction
    | LqlComparison
    | LqlConjunction
    | LqlOperator
    | LqlBetween
    | LqlCast
    | LqlCase
    | LqlStar;

export type LqlBaseTable = {
    type: 'BASE_TABLE';
    alias: string;
    query_location: number;
    schema_name: string;
    table_name: string;
};

export type LqlOrder = {
    type: 'ASCENDING' | 'DESCENDING' | 'ORDER_DEFAULT';
    null_order: 'ORDER_DEFAULT' | 'NULLS FIRST' | 'NULLS LAST';
    expression: LqlExpression;
};

export type LqlModifier =
    | { type: 'ORDER_MODIFIER'; orders: LqlOrder[] }
    | { type: 'LIMIT_MODIFIER'; limit: LqlExpression | null; offset: null };

export type LqlSelect = {
    type: 'SELECT_NODE';
    modifiers: LqlModifier[];
    select_list: LqlExpression[];
    from_table: LqlBaseTable;
    where_clause: LqlExpression | null;
    group_expressions: LqlExpression[];
    aggregate_handling: 'STANDARD_HANDLING' | 'FORCE_AGGREGATES';
    having: LqlExpression | null;
};

/** Why a query can't run: the part of the SQL live tables don't support. */
export class LqlUnsupportedError extends Error {}

/**
 * A node type DuckDB serialized that this file doesn't list: either SQL
 * live tables can't run, or a DuckDB upgrade changed the tree's shape.
 */
export class LqlUnknownShapeError extends LqlUnsupportedError {}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Why the constructs DuckDB names by node type refuse, in users' words. */
const UNSUPPORTED_REASONS: Record<string, string> = {
    SET_OPERATION_NODE:
        "UNION, INTERSECT and EXCEPT aren't supported on live tables",
    RECURSIVE_CTE_NODE: "CTEs (WITH) aren't supported on live tables",
    CTE_NODE: "CTEs (WITH) aren't supported on live tables",
    JOIN: 'it reads more than one table. Query one live table: the joins its model defines are already its columns',
    SUBQUERY:
        "subqueries aren't supported on live tables. Query the live table itself",
    TABLE_FUNCTION:
        "table functions aren't supported on live tables. Query the live table itself",
    EXPRESSION_LIST: "VALUES lists aren't supported on live tables",
    PIVOT: "PIVOT isn't supported on live tables",
    EMPTY: 'it reads no table. Query a live table, as FROM live.<table>',
    WINDOW: "window functions aren't supported on live tables",
    LAMBDA: "lambdas aren't supported on live tables",
    LAMBDA_REF: "lambdas aren't supported on live tables",
    PARAMETER: "parameters aren't supported on live tables",
    POSITIONAL_REFERENCE:
        "positional references (#1) aren't supported on live tables",
    COLLATE: "COLLATE isn't supported on live tables",
    SUBQUERY_EXPRESSION: "subqueries aren't supported on live tables",
};

const unsupported = (reason: string) => new LqlUnsupportedError(reason);

/** The node's label for messages: its DuckDB class, or its type. */
const nodeName = (node: Json): string =>
    String(node.class ?? node.type ?? 'node');

const refuseNode = (node: Json, path: string): never => {
    const type = String(node.type);
    const reason =
        UNSUPPORTED_REASONS[type] ?? UNSUPPORTED_REASONS[String(node.class)];
    if (reason) throw unsupported(reason);
    throw new LqlUnknownShapeError(
        `DuckDB reads part of it as ${nodeName(node)} ${type}, which live tables don't run (${path})`,
    );
};

/**
 * The fields of a node, each with its check; any other field refuses. A
 * check returning false means the field holds a value Lightdash doesn't
 * read, such as a FILTER clause on an aggregate.
 */
type FieldChecks = Record<string, (value: unknown, path: string) => boolean>;

const checkFields = (node: Json, path: string, checks: FieldChecks) => {
    const extra = Object.keys(node).find((key) => !Object.hasOwn(checks, key));
    if (extra !== undefined) {
        throw new LqlUnknownShapeError(
            `${nodeName(node)} has a field "${extra}" Lightdash doesn't read (${path})`,
        );
    }
    Object.entries(checks).forEach(([key, check]) => {
        if (!Object.hasOwn(node, key)) {
            throw new LqlUnknownShapeError(
                `${nodeName(node)} is missing "${key}" (${path})`,
            );
        }
        if (!check(node[key], `${path}.${key}`)) {
            throw new LqlUnsupportedError(
                `${nodeName(node)} with ${key} set isn't supported on live tables (${path})`,
            );
        }
    });
};

const any = () => true;
const isString = (value: unknown) => typeof value === 'string';
const isEmptyString = (value: unknown) => value === '';
const isNumber = (value: unknown) => typeof value === 'number';
const isBoolean = (value: unknown) => typeof value === 'boolean';
const isFalse = (value: unknown) => value === false;
const isNull = (value: unknown) => value === null;
const isEmptyList = (value: unknown) =>
    Array.isArray(value) && value.length === 0;
const isOneOf =
    (...values: string[]) =>
    (value: unknown) =>
        typeof value === 'string' && values.includes(value);
const isStringList = (value: unknown) =>
    Array.isArray(value) && value.every(isString);

const NODE_BASE: FieldChecks = {
    class: isString,
    type: isString,
    alias: isString,
    query_location: isNumber,
};

const checkLogicalType = (value: unknown, path: string): boolean => {
    if (!isObject(value)) return false;
    checkFields(value, path, {
        id: isString,
        type_info: (info, infoPath) => {
            if (info === null) return true;
            if (!isObject(info) || info.type !== 'DECIMAL_TYPE_INFO') {
                return false;
            }
            checkFields(info, infoPath, {
                type: isString,
                alias: isEmptyString,
                extension_info: isNull,
                width: isNumber,
                scale: isNumber,
            });
            return true;
        },
    });
    return true;
};

const COMPARISON_TYPES: LqlComparisonType[] = [
    'COMPARE_EQUAL',
    'COMPARE_NOTEQUAL',
    'COMPARE_LESSTHAN',
    'COMPARE_GREATERTHAN',
    'COMPARE_LESSTHANOREQUALTO',
    'COMPARE_GREATERTHANOREQUALTO',
    'COMPARE_DISTINCT_FROM',
    'COMPARE_NOT_DISTINCT_FROM',
];

const OPERATOR_TYPES: LqlOperatorType[] = [
    'OPERATOR_NOT',
    'OPERATOR_IS_NULL',
    'OPERATOR_IS_NOT_NULL',
    'COMPARE_IN',
    'COMPARE_NOT_IN',
    'OPERATOR_COALESCE',
];

/** An ORDER BY inside a function call, which only ordered aggregates use. */
const isNoOrder = (value: unknown) =>
    isObject(value) &&
    value.type === 'ORDER_MODIFIER' &&
    isEmptyList(value.orders) &&
    Object.keys(value).length === 2;

function checkExpression(
    node: unknown,
    path: string,
): asserts node is LqlExpression {
    if (!isObject(node)) {
        throw new LqlUnknownShapeError(`Expected an expression (${path})`);
    }
    const expression = (value: unknown, at: string) => {
        checkExpression(value, at);
        return true;
    };
    const expressions = (value: unknown, at: string) =>
        Array.isArray(value) &&
        value.every((child, index) => expression(child, `${at}[${index}]`));
    switch (node.class) {
        case 'COLUMN_REF':
            return checkFields(node, path, {
                ...NODE_BASE,
                type: isOneOf('COLUMN_REF'),
                column_names: isStringList,
            });
        case 'CONSTANT':
            return checkFields(node, path, {
                ...NODE_BASE,
                type: isOneOf('VALUE_CONSTANT'),
                value: (value, at) => {
                    if (!isObject(value)) return false;
                    checkFields(value, at, {
                        type: checkLogicalType,
                        is_null: isBoolean,
                        ...(Object.hasOwn(value, 'value')
                            ? { value: any }
                            : {}),
                    });
                    return true;
                },
            });
        case 'FUNCTION':
            return checkFields(node, path, {
                ...NODE_BASE,
                type: isOneOf('FUNCTION'),
                function_name: isString,
                schema: isEmptyString,
                catalog: isEmptyString,
                children: expressions,
                filter: isNull,
                order_bys: isNoOrder,
                distinct: isBoolean,
                is_operator: isBoolean,
                export_state: isFalse,
            });
        case 'COMPARISON':
            if (!COMPARISON_TYPES.includes(node.type as LqlComparisonType)) {
                return refuseNode(node, path);
            }
            return checkFields(node, path, {
                ...NODE_BASE,
                left: expression,
                right: expression,
            });
        case 'CONJUNCTION':
            return checkFields(node, path, {
                ...NODE_BASE,
                type: isOneOf('CONJUNCTION_AND', 'CONJUNCTION_OR'),
                children: expressions,
            });
        case 'OPERATOR':
            if (!OPERATOR_TYPES.includes(node.type as LqlOperatorType)) {
                return refuseNode(node, path);
            }
            return checkFields(node, path, {
                ...NODE_BASE,
                children: expressions,
            });
        case 'BETWEEN':
            return checkFields(node, path, {
                ...NODE_BASE,
                type: isOneOf('COMPARE_BETWEEN'),
                input: expression,
                lower: expression,
                upper: expression,
            });
        case 'CAST':
            return checkFields(node, path, {
                ...NODE_BASE,
                type: isOneOf('OPERATOR_CAST'),
                child: expression,
                cast_type: checkLogicalType,
                try_cast: isFalse,
            });
        case 'CASE':
            return checkFields(node, path, {
                ...NODE_BASE,
                type: isOneOf('CASE_EXPR'),
                case_checks: (checks, at) =>
                    Array.isArray(checks) &&
                    checks.every((check, index) => {
                        if (!isObject(check)) return false;
                        checkFields(check, `${at}[${index}]`, {
                            when_expr: expression,
                            then_expr: expression,
                        });
                        return true;
                    }),
                else_expr: expression,
            });
        case 'STAR':
            return checkFields(node, path, {
                ...NODE_BASE,
                type: isOneOf('STAR'),
                relation_name: isString,
                exclude_list: isEmptyList,
                replace_list: isEmptyList,
                rename_list: isEmptyList,
                qualified_exclude_list: isEmptyList,
                columns: isFalse,
                expr: isNull,
            });
        default:
            return refuseNode(node, path);
    }
}

const checkTable = (value: unknown, path: string): boolean => {
    if (!isObject(value)) return false;
    if (value.type !== 'BASE_TABLE') return refuseNode(value, path);
    checkFields(value, path, {
        type: isString,
        alias: isString,
        query_location: isNumber,
        schema_name: isString,
        table_name: isString,
        catalog_name: isEmptyString,
        sample: isNull,
        column_name_alias: isEmptyList,
        at_clause: isNull,
    });
    return true;
};

const checkModifier = (value: unknown, path: string): boolean => {
    if (!isObject(value)) return false;
    switch (value.type) {
        case 'ORDER_MODIFIER':
            checkFields(value, path, {
                type: isString,
                orders: (orders, at) =>
                    Array.isArray(orders) &&
                    orders.every((order, index) => {
                        if (!isObject(order)) return false;
                        checkFields(order, `${at}[${index}]`, {
                            type: isOneOf(
                                'ASCENDING',
                                'DESCENDING',
                                'ORDER_DEFAULT',
                            ),
                            null_order: isOneOf(
                                'ORDER_DEFAULT',
                                'NULLS FIRST',
                                'NULLS LAST',
                            ),
                            expression: (expression, expressionPath) => {
                                checkExpression(expression, expressionPath);
                                return true;
                            },
                        });
                        return true;
                    }),
            });
            return true;
        case 'LIMIT_MODIFIER':
            checkFields(value, path, {
                type: isString,
                limit: (limit, at) => {
                    if (limit !== null) checkExpression(limit, at);
                    return true;
                },
                offset: isNull,
            });
            return true;
        case 'DISTINCT_MODIFIER':
            throw unsupported(
                "SELECT DISTINCT isn't supported on live tables. Rows are already one per group of the selected columns",
            );
        default:
            return refuseNode(value, path);
    }
};

/** GROUP BY a, b is one grouping set of every expression; ROLLUP and CUBE are more. */
const isPlainGrouping = (sets: unknown, groupExpressions: unknown) =>
    Array.isArray(sets) &&
    Array.isArray(groupExpressions) &&
    (groupExpressions.length === 0
        ? sets.length === 0
        : sets.length === 1 &&
          Array.isArray(sets[0]) &&
          sets[0].length === groupExpressions.length &&
          sets[0].every((index, at) => index === at));

const checkSelect = (node: unknown, path: string): node is LqlSelect => {
    if (!isObject(node)) {
        throw new LqlUnknownShapeError(`Expected a query (${path})`);
    }
    if (node.type !== 'SELECT_NODE') return refuseNode(node, path);
    const expression = (value: unknown, at: string) => {
        if (value !== null) checkExpression(value, at);
        return true;
    };
    const expressions = (value: unknown, at: string) =>
        Array.isArray(value) &&
        value.every((child, index) => expression(child, `${at}[${index}]`));
    checkFields(node, path, {
        type: isString,
        modifiers: (modifiers, at) =>
            Array.isArray(modifiers) &&
            modifiers.every((modifier, index) =>
                checkModifier(modifier, `${at}[${index}]`),
            ),
        cte_map: (cteMap, at) => {
            if (!isObject(cteMap) || !Array.isArray(cteMap.map)) return false;
            if (cteMap.map.length > 0) {
                throw unsupported(
                    "CTEs (WITH) aren't supported on live tables",
                );
            }
            return Object.keys(cteMap).length === 1;
        },
        select_list: expressions,
        from_table: checkTable,
        where_clause: expression,
        group_expressions: expressions,
        group_sets: (sets) => isPlainGrouping(sets, node.group_expressions),
        aggregate_handling: isOneOf('STANDARD_HANDLING', 'FORCE_AGGREGATES'),
        having: expression,
        sample: isNull,
        qualify: isNull,
    });
    return true;
};

/**
 * The one SELECT a parsed query holds, checked against the subset above.
 * Throws `LqlUnsupportedError` naming the first part it doesn't allow.
 */
export const validateLqlStatement = (tree: unknown): LqlSelect => {
    if (!isObject(tree) || !Array.isArray(tree.statements)) {
        throw new LqlUnknownShapeError("DuckDB's parse tree has no statements");
    }
    checkFields(tree, '$', { error: isFalse, statements: any });
    const { statements } = tree;
    if (statements.length !== 1) {
        throw new LqlUnsupportedError(
            `it has ${statements.length} statements. Run one query at a time`,
        );
    }
    const [statement] = statements;
    if (!isObject(statement)) {
        throw new LqlUnknownShapeError(
            'Expected a statement ($.statements[0])',
        );
    }
    checkFields(statement, '$.statements[0]', {
        node: any,
        named_param_map: isEmptyList,
    });
    const { node } = statement;
    checkSelect(node, '$.statements[0].node');
    return node as LqlSelect;
};

/**
 * One SELECT node anywhere in a parsed query, such as a CTE's, checked
 * against the subset above. Throws `LqlUnsupportedError` naming the first
 * part it doesn't allow.
 */
export const validateLqlSelect = (node: unknown, path: string): LqlSelect => {
    checkSelect(node, path);
    return node as LqlSelect;
};

/** A constant's value as JavaScript, or undefined when Lightdash can't read it. */
export const getLqlConstantValue = (
    node: LqlConstant,
): string | number | boolean | null | undefined => {
    const { type, is_null: isNullValue, value } = node.value;
    if (isNullValue) return null;
    switch (type.id) {
        case 'VARCHAR':
            return typeof value === 'string' ? value : undefined;
        case 'BOOLEAN':
            return typeof value === 'boolean' ? value : undefined;
        case 'TINYINT':
        case 'SMALLINT':
        case 'INTEGER':
        case 'BIGINT':
        case 'DOUBLE':
        case 'FLOAT':
            return typeof value === 'number' ? value : undefined;
        case 'DECIMAL':
            return typeof value === 'number' && type.type_info
                ? value / 10 ** type.type_info.scale
                : undefined;
        default:
            return undefined;
    }
};

/** A literal: a constant, or a constant cast to a type (`DATE '2026-01-01'`, `true`). */
export const getLqlLiteral = (
    node: LqlExpression,
): string | number | boolean | null | undefined => {
    if (node.class === 'CONSTANT') return getLqlConstantValue(node);
    if (node.class === 'CAST' && node.child.class === 'CONSTANT') {
        const value = getLqlConstantValue(node.child);
        if (typeof value !== 'string') return undefined;
        switch (node.cast_type.id) {
            case 'BOOLEAN':
                if (['t', 'true'].includes(value.toLowerCase())) return true;
                if (['f', 'false'].includes(value.toLowerCase())) return false;
                return undefined;
            case 'DATE':
            case 'TIMESTAMP':
            case 'TIMESTAMP WITH TIME ZONE':
            case 'VARCHAR':
                return value;
            default:
                return undefined;
        }
    }
    if (
        node.class === 'FUNCTION' &&
        node.function_name === '-' &&
        node.is_operator &&
        node.children.length === 1
    ) {
        const [child] = node.children;
        const value = getLqlLiteral(child);
        return typeof value === 'number' ? -value : undefined;
    }
    return undefined;
};

/** Every column a query or expression reads, by its last name part. */
export const getLqlColumnRefs = (node: unknown): LqlColumnRef[] => {
    if (Array.isArray(node)) return node.flatMap(getLqlColumnRefs);
    if (!isObject(node)) return [];
    if (node.class === 'COLUMN_REF') return [node as LqlColumnRef];
    return Object.values(node).flatMap(getLqlColumnRefs);
};
