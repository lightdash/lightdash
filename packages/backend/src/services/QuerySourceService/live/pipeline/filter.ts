import {
    assertUnreachable,
    FilterOperator,
    type FieldId,
} from '@lightdash/common';
import { toNumber } from './bins';

/** Operators the composer step applies to rows, as Lightdash's SQL would. */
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

/** One filter the composer step applies to a field of every row. */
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

const isMissing = (value: unknown) => value === null || value === undefined;

/** Equal as SQL compares them: numbers as numbers, the rest as text. */
const isEqual = (value: unknown, expected: unknown, caseSensitive: boolean) => {
    if (typeof value === 'number' || typeof expected === 'number') {
        return (
            toNumber(value) !== null && toNumber(value) === toNumber(expected)
        );
    }
    const text = (item: unknown) =>
        caseSensitive ? String(item) : String(item).toUpperCase();
    return text(value) === text(expected);
};

const toText = (value: unknown, caseSensitive: boolean) =>
    caseSensitive ? String(value) : String(value).toUpperCase();

/** A number comparison: false for a missing or non-numeric value, as SQL's NULL. */
const compareNumber = (
    value: unknown,
    bound: unknown,
    holds: (value: number, bound: number) => boolean,
) => {
    const number = toNumber(value);
    const limit = toNumber(bound);
    return number !== null && limit !== null && holds(number, limit);
};

/**
 * Whether a row keeps through one filter, with Lightdash's SQL semantics:
 * "is not" and "doesn't include" keep empty values, other comparisons drop
 * them, and a filter without values keeps every row.
 */
export const matchesLiveRowFilter = (
    row: Record<string, unknown>,
    { fieldId, operator, values, caseSensitive }: LiveRowFilter,
): boolean => {
    const value = row[fieldId];
    const texts = values
        .filter((item) => !isMissing(item) && item !== '')
        .map((item) => toText(item, caseSensitive));
    switch (operator) {
        case FilterOperator.NULL:
            return isMissing(value);
        case FilterOperator.NOT_NULL:
            return !isMissing(value);
        case FilterOperator.EQUALS:
            return (
                values.length === 0 ||
                (!isMissing(value) &&
                    values.some((item) => isEqual(value, item, caseSensitive)))
            );
        case FilterOperator.NOT_EQUALS:
            return (
                values.length === 0 ||
                isMissing(value) ||
                !values.some((item) => isEqual(value, item, caseSensitive))
            );
        case FilterOperator.INCLUDE:
            return (
                texts.length === 0 ||
                (!isMissing(value) &&
                    texts.some((text) =>
                        toText(value, caseSensitive).includes(text),
                    ))
            );
        case FilterOperator.NOT_INCLUDE:
            return (
                texts.length === 0 ||
                isMissing(value) ||
                texts.every(
                    (text) => !toText(value, caseSensitive).includes(text),
                )
            );
        case FilterOperator.STARTS_WITH:
            return (
                texts.length === 0 ||
                (!isMissing(value) &&
                    texts.some((text) =>
                        toText(value, caseSensitive).startsWith(text),
                    ))
            );
        case FilterOperator.ENDS_WITH:
            return (
                texts.length === 0 ||
                (!isMissing(value) &&
                    texts.some((text) =>
                        toText(value, caseSensitive).endsWith(text),
                    ))
            );
        case FilterOperator.GREATER_THAN:
            return compareNumber(value, values[0], (a, b) => a > b);
        case FilterOperator.GREATER_THAN_OR_EQUAL:
            return compareNumber(value, values[0], (a, b) => a >= b);
        case FilterOperator.LESS_THAN:
            return compareNumber(value, values[0], (a, b) => a < b);
        case FilterOperator.LESS_THAN_OR_EQUAL:
            return compareNumber(value, values[0], (a, b) => a <= b);
        default:
            return assertUnreachable(operator, 'Unknown live row filter');
    }
};

/** Rows that keep through every filter. */
export const filterLiveRows = (
    rows: Record<string, unknown>[],
    filters: LiveRowFilter[],
): Record<string, unknown>[] =>
    filters.length === 0
        ? rows
        : rows.filter((row) =>
              filters.every((filter) => matchesLiveRowFilter(row, filter)),
          );
