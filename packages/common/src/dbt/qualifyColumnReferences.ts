/**
 * Tokenizer (not a parser) that prefixes known columns in raw warehouse SQL
 * with `${TABLE}`. Not a sanitiser; input it cannot read is returned unchanged.
 */

type Token =
    | { kind: 'word'; text: string; start: number; end: number }
    | { kind: 'backtick'; text: string; start: number; end: number }
    | { kind: 'string'; start: number; end: number }
    | { kind: 'other'; text: string; start: number; end: number };

/**
 * Words that are syntax rather than a column in the positions an expr uses
 * them. A known column with one of these names is left unqualified.
 */
const NEVER_QUALIFIED = new Set([
    // Keywords of scalar and window expressions.
    'all',
    'and',
    'any',
    'array',
    'as',
    'asc',
    'at',
    'between',
    'by',
    'case',
    'cast',
    'collate',
    'current',
    'desc',
    'distinct',
    'div',
    'else',
    'end',
    'escape',
    'exists',
    'false',
    'filter',
    'first',
    'following',
    'for',
    'from',
    'group',
    'groups',
    'ignore',
    'ilike',
    'in',
    'interval',
    'is',
    'last',
    'like',
    'map',
    'mod',
    'not',
    'null',
    'nulls',
    'or',
    'order',
    'over',
    'partition',
    'preceding',
    'range',
    'respect',
    'rlike',
    'row',
    'rows',
    'similar',
    'some',
    'struct',
    'then',
    'to',
    'true',
    'unbounded',
    'using',
    'when',
    'where',
    'within',
    'xor',
    'zone',
    // Date parts, passed bare to functions: DATE_TRUNC(d, MONTH),
    // DATEDIFF(day, a, b), INTERVAL 1 DAY.
    'century',
    'day',
    'dayofweek',
    'dayofyear',
    'decade',
    'dow',
    'doy',
    'epoch',
    'hour',
    'isodow',
    'isoweek',
    'isoyear',
    'microsecond',
    'millennium',
    'millisecond',
    'minute',
    'month',
    'nanosecond',
    'quarter',
    'second',
    'week',
    'year',
]);

const isWordStart = (code: number): boolean =>
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 95 || // _
    code > 127;

const isDigit = (code: number): boolean => code >= 48 && code <= 57;

const isWordPart = (code: number): boolean =>
    isWordStart(code) || isDigit(code) || code === 36; // $

const isWhitespace = (code: number): boolean =>
    code === 32 || (code >= 9 && code <= 13);

/**
 * Single pass, no backtracking. Returns null for input it cannot read with
 * confidence in every supported dialect; whitespace and comments are dropped.
 */
const tokenize = (sql: string): Token[] | null => {
    const tokens: Token[] = [];
    const { length } = sql;
    let i = 0;
    while (i < length) {
        const code = sql.charCodeAt(i);
        const char = sql[i];
        const next = sql[i + 1];
        const start = i;

        if (isWhitespace(code)) {
            i += 1;
        } else if (char === '-' && next === '-') {
            const lineEnd = sql.indexOf('\n', i);
            i = lineEnd === -1 ? length : lineEnd + 1;
        } else if (char === '/' && next === '*') {
            const close = sql.indexOf('*/', i + 2);
            if (close === -1) return null;
            i = close + 2;
        } else if (char === "'" || char === '"' || char === '`') {
            // Triple-quoted strings (BigQuery) nest quotes differently.
            if (next === char && sql[i + 2] === char) return null;
            i += 1;
            let closed = false;
            while (i < length && !closed) {
                const inner = sql[i];
                // Backslash is an escape in some dialects and a plain
                // character in others, so the end of the literal is unknown.
                if (inner === '\\') return null;
                if (inner === char) {
                    if (sql[i + 1] === char) {
                        i += 2;
                    } else {
                        closed = true;
                        i += 1;
                    }
                } else {
                    i += 1;
                }
            }
            if (!closed) return null;
            if (char === '`') {
                tokens.push({
                    kind: 'backtick',
                    text: sql.slice(start + 1, i - 1),
                    start,
                    end: i,
                });
            } else {
                // Double quotes are an identifier in some dialects and a
                // string in others; either way they are left alone.
                tokens.push({ kind: 'string', start, end: i });
            }
        } else if (char === '$') {
            if (next === '{') {
                // Lightdash reference such as ${TABLE} or ${orders.amount}.
                const close = sql.indexOf('}', i + 2);
                if (close === -1) return null;
                i = close + 1;
                tokens.push({
                    kind: 'other',
                    text: sql.slice(start, i),
                    start,
                    end: i,
                });
            } else if (next !== undefined && isDigit(next.charCodeAt(0))) {
                i += 1;
                while (i < length && isDigit(sql.charCodeAt(i))) i += 1;
                tokens.push({
                    kind: 'other',
                    text: sql.slice(start, i),
                    start,
                    end: i,
                });
            } else {
                // Dollar-quoted string ($$ … $$ or $tag$ … $tag$).
                return null;
            }
        } else if (char === '#' || (char === '/' && next === '/')) {
            // A comment in some dialects, an operator in others.
            return null;
        } else if (char === '{') {
            // Unrendered Jinja or an ODBC escape.
            return null;
        } else if (isDigit(code)) {
            // A number, including forms like 1e5 and 0x1F, so that its letters
            // are not read as a word.
            i += 1;
            while (
                i < length &&
                (isWordPart(sql.charCodeAt(i)) || sql[i] === '.')
            ) {
                i += 1;
            }
            tokens.push({
                kind: 'other',
                text: sql.slice(start, i),
                start,
                end: i,
            });
        } else if (isWordStart(code)) {
            i += 1;
            while (i < length && isWordPart(sql.charCodeAt(i))) i += 1;
            tokens.push({
                kind: 'word',
                text: sql.slice(start, i),
                start,
                end: i,
            });
        } else {
            const pair = sql.slice(i, i + 2);
            const text =
                pair === '::' || pair === '->' || pair === '=>' ? pair : char;
            i += text.length;
            tokens.push({ kind: 'other', text, start, end: i });
        }
    }
    return tokens;
};

const isOther = (token: Token | undefined, text: string): boolean =>
    token?.kind === 'other' && token.text === text;

const isKeyword = (token: Token | undefined, keyword: string): boolean =>
    token?.kind === 'word' && token.text.toLowerCase() === keyword;

/**
 * Returns `expr` with every bare reference to one of `knownColumns` prefixed
 * with `${TABLE}.`, or `expr` unchanged when it cannot be read safely.
 * Matching is case-insensitive, as unquoted identifiers are.
 */
export const qualifyColumnReferences = (
    expr: string,
    knownColumns: ReadonlySet<string>,
): string => {
    if (knownColumns.size === 0) return expr;
    const tokens = tokenize(expr);
    if (tokens === null) return expr;

    const insertAt: number[] = [];
    for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index];
        const previous = tokens[index - 1];
        const following = tokens[index + 1];

        // A subquery has its own scope: a prefix there would turn an inner
        // column into a reference to the outer table.
        if (isKeyword(token, 'select')) return expr;
        // A lambda (x -> x + 1) declares names that shadow columns. The same
        // arrow is a JSON operator when a literal key follows it.
        if (
            isOther(token, '->') &&
            following?.kind !== 'string' &&
            !(following?.kind === 'other' && /^\d/.test(following.text))
        ) {
            return expr;
        }

        const isCandidate =
            (token.kind === 'word' || token.kind === 'backtick') &&
            knownColumns.has(token.text.toLowerCase());
        const isSyntaxWord =
            token.kind === 'word' &&
            NEVER_QUALIFIED.has(token.text.toLowerCase());
        const isAlreadyQualifiedOrField =
            isOther(previous, '.') || isOther(previous, ':');
        const isTypeOrAlias =
            isOther(previous, '::') || isKeyword(previous, 'as');
        const isFunctionOrRelation =
            isOther(following, '(') || isOther(following, '.');
        // `date '2026-01-01'` is a typed literal, `name => 1` a named argument
        // and `EXTRACT(date FROM x)` a date part.
        const isLiteralPrefixOrArgument =
            following?.kind === 'string' ||
            isOther(following, '=>') ||
            (isKeyword(following, 'from') &&
                (isOther(previous, '(') || previous === undefined));

        if (
            isCandidate &&
            !isSyntaxWord &&
            !isAlreadyQualifiedOrField &&
            !isTypeOrAlias &&
            !isFunctionOrRelation &&
            !isLiteralPrefixOrArgument
        ) {
            insertAt.push(token.start);
        }
    }

    if (insertAt.length === 0) return expr;
    let result = '';
    let cursor = 0;
    insertAt.forEach((position) => {
        result += `${expr.slice(cursor, position)}\${TABLE}.`;
        cursor = position;
    });
    return result + expr.slice(cursor);
};
