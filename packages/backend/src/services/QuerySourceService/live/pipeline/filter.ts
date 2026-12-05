import {
    assertUnreachable,
    DimensionType,
    FilterOperator,
    type FieldId,
} from '@lightdash/common';

/** A value as a number, as JavaScript's `Number` reads it; null when none. */
export const toNumber = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

/** Operators the local step applies to rows, as Lightdash's SQL would. */
export const LIVE_ROW_FILTER_OPERATORS = [
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
] as const;

export type LiveRowFilterOperator = (typeof LIVE_ROW_FILTER_OPERATORS)[number];

/** One filter the local step applies to a field of every row. */
export type LiveRowFilter = {
    fieldId: FieldId;
    operator: LiveRowFilterOperator;
    values: unknown[];
    caseSensitive: boolean;
};

export const isLiveRowFilterOperator = (
    operator: FilterOperator,
): operator is LiveRowFilterOperator =>
    (LIVE_ROW_FILTER_OPERATORS as readonly FilterOperator[]).includes(operator);

/**
 * A value in the local step's SQL: its expression, and its type when the
 * fetch's columns say it. Without one, SQL checks what DuckDB holds.
 */
export type LiveSqlValue = { sql: string; type?: DimensionType };

export const toSqlText = (text: string) => `'${text.replaceAll("'", "''")}'`;

export const toSqlNumber = (number: number) => String(number);

const NUMERIC_TYPE = `'INT|DOUBLE|FLOAT|DECIMAL|REAL|NUMERIC'`;

/** Whether the value is a number, as SQL: true, false, or a runtime check. */
const isNumberSql = ({ sql, type }: LiveSqlValue) => {
    if (type === DimensionType.NUMBER) return 'TRUE';
    if (type !== undefined) return 'FALSE';
    return `regexp_matches(typeof(${sql}), ${NUMERIC_TYPE})`;
};

/** A number as JavaScript writes it: 2, not 2.0. */
export const toJsNumberTextSql = (number: string) =>
    `CASE WHEN ${number} = trunc(${number}) AND abs(${number}) < 1e15 THEN CAST(CAST(${number} AS BIGINT) AS VARCHAR) ELSE CAST(${number} AS VARCHAR) END`;

/** The value as text, as JavaScript's `String` writes it. */
export const toJsTextSql = (value: LiveSqlValue): string => {
    const { sql, type } = value;
    if (type === DimensionType.NUMBER) return toJsNumberTextSql(sql);
    if (type !== undefined) return `CAST(${sql} AS VARCHAR)`;
    return `CASE WHEN ${isNumberSql(value)} THEN ${toJsNumberTextSql(
        `TRY_CAST(${sql} AS DOUBLE)`,
    )} ELSE CAST(${sql} AS VARCHAR) END`;
};

const toCaseSql = (text: string, caseSensitive: boolean) =>
    caseSensitive ? text : `upper(${text})`;

const toCaseText = (item: unknown, caseSensitive: boolean) =>
    caseSensitive ? String(item) : String(item).toUpperCase();

const anyOf = (conditions: string[]) =>
    conditions.length === 0
        ? 'FALSE'
        : `(${conditions.map((condition) => `coalesce(${condition}, FALSE)`).join(' OR ')})`;

/** Equal as the old row filter compared: numbers as numbers, the rest as text. */
const toEqualsSql = (
    value: LiveSqlValue,
    item: unknown,
    caseSensitive: boolean,
) => {
    const number = toNumber(item);
    const numeric =
        number === null
            ? 'FALSE'
            : `TRY_CAST(${value.sql} AS DOUBLE) = ${toSqlNumber(number)}`;
    if (typeof item === 'number') return numeric;
    const text = `${toCaseSql(toJsTextSql(value), caseSensitive)} = ${toSqlText(
        toCaseText(item, caseSensitive),
    )}`;
    return `CASE WHEN ${isNumberSql(value)} THEN ${numeric} ELSE ${text} END`;
};

/** A number comparison: false for a missing or non-numeric value, as SQL's NULL. */
const toCompareSql = (
    value: LiveSqlValue,
    bound: unknown,
    operator: string,
) => {
    const limit = toNumber(bound);
    return limit === null
        ? 'FALSE'
        : `coalesce(TRY_CAST(${value.sql} AS DOUBLE) ${operator} ${toSqlNumber(limit)}, FALSE)`;
};

/**
 * One filter as a SQL condition, with Lightdash's SQL semantics: "is not"
 * and "doesn't include" keep empty values, other comparisons drop them,
 * and a filter without values keeps every row.
 */
export const toLiveFilterSql = (
    value: LiveSqlValue,
    { operator, values, caseSensitive }: LiveRowFilter,
): string => {
    const missing = `${value.sql} IS NULL`;
    const texts = values
        .filter((item) => item !== null && item !== undefined && item !== '')
        .map((item) => toSqlText(toCaseText(item, caseSensitive)));
    const text = toCaseSql(toJsTextSql(value), caseSensitive);
    const matchesText = (fn: string) =>
        anyOf(texts.map((item) => `${fn}(${text}, ${item})`));
    const equals = () =>
        anyOf(values.map((item) => toEqualsSql(value, item, caseSensitive)));
    switch (operator) {
        case FilterOperator.NULL:
            return missing;
        case FilterOperator.NOT_NULL:
            return `${value.sql} IS NOT NULL`;
        case FilterOperator.EQUALS:
            return values.length === 0
                ? 'TRUE'
                : `(NOT ${missing} AND ${equals()})`;
        case FilterOperator.NOT_EQUALS:
            return values.length === 0
                ? 'TRUE'
                : `(${missing} OR NOT ${equals()})`;
        case FilterOperator.INCLUDE:
            return texts.length === 0
                ? 'TRUE'
                : `(NOT ${missing} AND ${matchesText('contains')})`;
        case FilterOperator.NOT_INCLUDE:
            return texts.length === 0
                ? 'TRUE'
                : `(${missing} OR NOT ${matchesText('contains')})`;
        case FilterOperator.STARTS_WITH:
            return texts.length === 0
                ? 'TRUE'
                : `(NOT ${missing} AND ${matchesText('starts_with')})`;
        case FilterOperator.ENDS_WITH:
            return texts.length === 0
                ? 'TRUE'
                : `(NOT ${missing} AND ${matchesText('ends_with')})`;
        case FilterOperator.GREATER_THAN:
            return toCompareSql(value, values[0], '>');
        case FilterOperator.GREATER_THAN_OR_EQUAL:
            return toCompareSql(value, values[0], '>=');
        case FilterOperator.LESS_THAN:
            return toCompareSql(value, values[0], '<');
        case FilterOperator.LESS_THAN_OR_EQUAL:
            return toCompareSql(value, values[0], '<=');
        default:
            return assertUnreachable(operator, 'Unknown live row filter');
    }
};

/**
 * Sort keys for one value: numbers as numbers, text close to how
 * `localeCompare` orders it, and missing values last in either direction.
 */
export const toLiveSortSql = (
    value: LiveSqlValue,
    descending: boolean,
): string[] => {
    const direction = descending ? 'DESC' : 'ASC';
    const opposite = descending ? 'ASC' : 'DESC';
    if (value.type === DimensionType.NUMBER) {
        return [`${value.sql} ${direction} NULLS LAST`];
    }
    const text = toJsTextSql(value);
    const numberKeys =
        value.type === undefined
            ? [
                  `CASE WHEN ${isNumberSql(value)} THEN TRY_CAST(${value.sql} AS DOUBLE) END ${direction} NULLS LAST`,
              ]
            : [];
    // Letters first, then accents, then case: lower case before upper
    return [
        ...numberKeys,
        `strip_accents(lower(${text})) ${direction} NULLS LAST`,
        `lower(${text}) ${direction} NULLS LAST`,
        `${text} ${opposite} NULLS LAST`,
    ];
};
