import { LqlSyntaxError, parseLql } from './parse';
import {
    getLqlLiteral,
    LqlUnsupportedError,
    validateLqlStatement,
    type LqlExpression,
    type LqlFunction,
} from './tree';

/** An LQL expression with no translation that means the same in the vendor's SQL. */
export class LqlUntranslatableError extends Error {}

const untranslatable = (message: string): never => {
    throw new LqlUntranslatableError(message);
};

/**
 * A vendor SQL dialect an LQL expression translates into. Each entry
 * writes the vendor's form of one DuckDB construct, and only where it
 * means what DuckDB means; anything else has no translation and stays
 * with the local step.
 */
export type LqlDialect = {
    name: string;
    /** A string literal, quoted and escaped the vendor's way. */
    string: (value: string) => string;
    /** DuckDB functions and operators by name, over translated arguments. */
    functions: Record<
        string,
        (args: string[], node: LqlFunction) => string | undefined
    >;
    /** Casts by DuckDB type id. */
    casts: Record<string, (value: string) => string>;
};

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** `${...}` field references, swapped for identifiers DuckDB can parse. */
const REFERENCE = /\$\{[^}]*\}/g;
const PLACEHOLDER = (index: number) => `lql_reference_${index}`;
const PLACEHOLDER_TABLE = 'lql_field';

const COMPARISONS: Record<string, string> = {
    COMPARE_EQUAL: '=',
    COMPARE_NOTEQUAL: '!=',
    COMPARE_LESSTHAN: '<',
    COMPARE_GREATERTHAN: '>',
    COMPARE_LESSTHANOREQUALTO: '<=',
    COMPARE_GREATERTHANOREQUALTO: '>=',
};

const translateNode = (
    node: LqlExpression,
    dialect: LqlDialect,
    references: string[],
): string => {
    const recur = (child: LqlExpression) =>
        translateNode(child, dialect, references);
    const literal = getLqlLiteral(node);
    if (literal !== undefined) {
        if (literal === null) return 'NULL';
        if (typeof literal === 'string') {
            // A reference inside a string is compiled there too
            return dialect.string(
                literal.replace(
                    /lql_reference_(\d+)/g,
                    (_, position: string) => references[Number(position)],
                ),
            );
        }
        if (typeof literal === 'boolean') return literal ? 'true' : 'false';
        if (typeof literal === 'number' && Number.isFinite(literal)) {
            return String(literal);
        }
        return untranslatable(`the literal ${String(literal)}`);
    }
    switch (node.class) {
        case 'COLUMN_REF':
            return node.column_names
                .map((name) => {
                    const match = /^lql_reference_(\d+)$/.exec(name);
                    if (match) return references[Number(match[1])];
                    return IDENTIFIER.test(name)
                        ? name
                        : untranslatable(`the column "${name}"`);
                })
                .join('.');
        case 'COMPARISON': {
            const operator = COMPARISONS[node.type];
            if (!operator) return untranslatable(node.type);
            return `(${recur(node.left)}) ${operator} (${recur(node.right)})`;
        }
        case 'CONJUNCTION':
            return node.children
                .map((child) => `(${recur(child)})`)
                .join(node.type === 'CONJUNCTION_AND' ? ' AND ' : ' OR ');
        case 'OPERATOR': {
            const [first, ...rest] = node.children.map(recur);
            switch (node.type) {
                case 'OPERATOR_NOT':
                    return `NOT (${first})`;
                case 'OPERATOR_IS_NULL':
                    return `(${first}) IS NULL`;
                case 'OPERATOR_IS_NOT_NULL':
                    return `(${first}) IS NOT NULL`;
                case 'COMPARE_IN':
                    return `(${first}) IN (${rest.join(', ')})`;
                case 'COMPARE_NOT_IN':
                    return `(${first}) NOT IN (${rest.join(', ')})`;
                case 'OPERATOR_COALESCE':
                    return `coalesce(${[first, ...rest].join(', ')})`;
                default:
                    return untranslatable('this operator');
            }
        }
        case 'BETWEEN':
            return `(${recur(node.input)}) BETWEEN (${recur(node.lower)}) AND (${recur(node.upper)})`;
        case 'CASE':
            return `CASE ${node.case_checks
                .map(
                    ({ when_expr: when, then_expr: then }) =>
                        `WHEN ${recur(when)} THEN ${recur(then)}`,
                )
                .join(' ')} ELSE ${recur(node.else_expr)} END`;
        case 'CAST': {
            const cast = dialect.casts[node.cast_type.id];
            return cast
                ? cast(recur(node.child))
                : untranslatable(`CAST to ${node.cast_type.id}`);
        }
        case 'FUNCTION': {
            const name = node.function_name.toLowerCase();
            const write = dialect.functions[
                node.distinct ? `${name} distinct` : name
            ] as LqlDialect['functions'][string] | undefined;
            const written = write?.(node.children.map(recur), node);
            return written ?? untranslatable(`${name}()`);
        }
        default:
            return untranslatable(node.class);
    }
};

/**
 * Translates one LQL expression, as stored YAML writes a field's `sql`
 * (`${...}` references kept as they are), into the dialect's SQL. DuckDB
 * parses it through the same allowlist as a query, so a shape it doesn't
 * know refuses; one with no translation that means the same throws
 * `LqlUntranslatableError`.
 */
export const translateLql = async (
    sql: string,
    dialect: LqlDialect,
): Promise<string> => {
    const references = sql.match(REFERENCE) ?? [];
    let index = 0;
    const parseable = sql.replace(REFERENCE, () => {
        const placeholder = PLACEHOLDER(index);
        index += 1;
        return placeholder;
    });
    let select;
    try {
        select = validateLqlStatement(
            await parseLql(`SELECT ${parseable} FROM ${PLACEHOLDER_TABLE}`),
        );
    } catch (error) {
        if (
            error instanceof LqlSyntaxError ||
            error instanceof LqlUnsupportedError
        ) {
            throw new LqlUntranslatableError(error.message);
        }
        throw error;
    }
    const isOneExpression =
        select.select_list.length === 1 &&
        select.from_table.table_name === PLACEHOLDER_TABLE &&
        !select.from_table.schema_name &&
        !select.where_clause &&
        !select.having &&
        select.group_expressions.length === 0 &&
        select.modifiers.length === 0 &&
        !select.select_list[0].alias;
    if (!isOneExpression) {
        throw new LqlUntranslatableError('it is more than one expression');
    }
    return translateNode(select.select_list[0], dialect, references);
};

/**
 * Translates each SQL once; a SQL with no translation maps to null, so the
 * local step computes the fields that use it. A parse that fails for any
 * other reason leaves the field local too: a refresh never fails on it.
 */
export const translateLqlFields = async (
    sqls: string[],
    dialect: LqlDialect,
): Promise<Record<string, string | null>> =>
    Object.fromEntries(
        await Promise.all(
            [...new Set(sqls)].map(async (sql) => {
                try {
                    return [sql, await translateLql(sql, dialect)] as const;
                } catch {
                    return [sql, null] as const;
                }
            }),
        ),
    );
