import { type LqlDialect } from '../../lql/translate';
import { getLqlLiteral } from '../../lql/tree';

const binary =
    (operator: string) =>
    ([left, right, ...rest]: string[]) =>
        right !== undefined && rest.length === 0
            ? `(${left}) ${operator} (${right})`
            : undefined;

const call = (name: string, arity: number) => (args: string[]) =>
    args.length === arity ? `${name}(${args.join(', ')})` : undefined;

/** `toStartOf*` for each `date_trunc` part; weeks start on Monday, as DuckDB's do. */
const DATE_TRUNC: Record<string, (value: string) => string> = {
    year: (value) => `toStartOfYear(${value})`,
    quarter: (value) => `toStartOfQuarter(${value})`,
    month: (value) => `toStartOfMonth(${value})`,
    week: (value) => `toStartOfWeek(${value}, 1)`,
    day: (value) => `toStartOfDay(${value})`,
    hour: (value) => `toStartOfHour(${value})`,
    minute: (value) => `toStartOfMinute(${value})`,
};

/** LIKE over a literal pattern with no backslash, which escapes in ClickHouse only. */
const like = (
    name: string,
    args: string[],
    node: Parameters<LqlDialect['functions'][string]>[1],
): string | undefined => {
    const pattern = getLqlLiteral(node.children[1]);
    return args.length === 2 &&
        typeof pattern === 'string' &&
        !pattern.includes('\\')
        ? `${name}(${args[0]}, ${args[1]})`
        : undefined;
};

/**
 * LQL as HogQL, for what means the same in both (see the semantics grid
 * in `lql/semantics.test.ts`):
 * - `/` divides as floats and gives Infinity on zero in both
 * - `lower`, `upper` and `length` work on characters, so the UTF-8 forms
 * - `LIKE` has no escape character in DuckDB and `\` in ClickHouse, so a
 *   pattern with `\` stays local
 * - `||` is NULL when either side is, like `concat`
 * - `COUNT(DISTINCT ...)` is exact in both
 * - `SUM`, `MIN` and `MAX` stay local: over no rows ClickHouse gives 0
 *   where DuckDB gives NULL
 * - integer casts stay local: DuckDB rounds 2.5 to 3, ClickHouse truncates
 * - `%` stays local: by zero DuckDB gives NULL, ClickHouse throws
 */
export const HOGQL_DIALECT: LqlDialect = {
    name: 'HogQL',
    string: (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`,
    casts: {
        VARCHAR: (value) => `toString(${value})`,
        DOUBLE: (value) => `toFloat(${value})`,
        DATE: (value) => `toDate(${value})`,
    },
    functions: {
        '+': ([left, right, ...rest]) => {
            if (rest.length > 0) return undefined;
            return right === undefined
                ? `+(${left})`
                : `(${left}) + (${right})`;
        },
        '-': ([left, right, ...rest]) => {
            if (rest.length > 0) return undefined;
            return right === undefined
                ? `-(${left})`
                : `(${left}) - (${right})`;
        },
        '*': binary('*'),
        '/': binary('/'),
        '||': ([left, right, ...rest]) =>
            right !== undefined && rest.length === 0
                ? `concat(${left}, ${right})`
                : undefined,
        '~~': (args, node) => like('like', args, node),
        '!~~': (args, node) => like('notLike', args, node),
        '~~*': (args, node) => like('ilike', args, node),
        '!~~*': (args, node) => like('notILike', args, node),
        lower: call('lowerUTF8', 1),
        upper: call('upperUTF8', 1),
        length: call('lengthUTF8', 1),
        abs: call('abs', 1),
        nullif: call('nullIf', 2),
        coalesce: (args) =>
            args.length > 0 ? `coalesce(${args.join(', ')})` : undefined,
        split_part: (args, node) => {
            // A positive index reads the same part; DuckDB counts from the end below 1
            const index = getLqlLiteral(node.children[2]);
            const delimiter = getLqlLiteral(node.children[1]);
            return args.length === 3 &&
                Number.isInteger(index) &&
                Number(index) > 0 &&
                typeof delimiter === 'string' &&
                delimiter.length > 0
                ? `splitByString(${args[1]}, ${args[0]})[${index}]`
                : undefined;
        },
        date_trunc: (args, node) => {
            const part = getLqlLiteral(node.children[0]);
            const write =
                typeof part === 'string'
                    ? DATE_TRUNC[part.toLowerCase()]
                    : undefined;
            return args.length === 2 && write ? write(args[1]) : undefined;
        },
        count: call('count', 1),
        count_star: (args) => (args.length === 0 ? 'count()' : undefined),
        'count distinct': (args) =>
            args.length === 1 ? `count(DISTINCT ${args[0]})` : undefined,
    },
};
