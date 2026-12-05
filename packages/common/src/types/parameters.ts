import { CompileError } from './errors';
import { type FilterOperator, type UnitOfTime } from './filter';
import type { LightdashProjectParameter } from './lightdashProjectConfig';

export type DateRangeUnit =
    | UnitOfTime.days
    | UnitOfTime.weeks
    | UnitOfTime.months
    | UnitOfTime.quarters
    | UnitOfTime.years;

/**
 * A `date_range` parameter's value: one date filter rule, without its target.
 * `values` holds one count, `[1]`, or the two custom dates; arrays rather than
 * tuples because the API schema generator can't read tuples.
 */
export type DateRangeParameterValue =
    | {
          operator: FilterOperator.IN_THE_PAST | FilterOperator.IN_THE_NEXT;
          values: number[];
          settings: { unitOfTime: DateRangeUnit; completed: boolean };
      }
    | {
          operator: FilterOperator.IN_THE_CURRENT;
          values: number[];
          settings: { unitOfTime: DateRangeUnit };
      }
    | {
          operator: FilterOperator.IN_BETWEEN;
          values: string[];
          settings: null;
      };

export type PrimitiveParameterValue = string | number | string[] | number[];

// Primitives stay inline so the API schema only gains the range alternative
export type ParameterValue =
    | string
    | number
    | string[]
    | number[]
    | DateRangeParameterValue;

/** Whether a value has a range value's shape; its contents are not checked. */
export const isDateRangeParameterValue = (
    value: unknown,
): value is DateRangeParameterValue =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export type EscapedParameterValue = string | number | Array<string | number>;

// Used anywhere we have parameters
export type ParametersValuesMap = Record<string, ParameterValue>;

/** The inclusive `YYYY-MM-DD` dates each date range parameter resolved to when a query ran, by parameter name. */
export type ResolvedDateRanges = Record<string, { start: string; end: string }>;

/** Values without date ranges; AI context carries ranges in their own fields. */
export type PrimitiveParametersValuesMap = Record<
    string,
    PrimitiveParameterValue
>;

export const omitDateRangeParameterValues = (
    values: ParametersValuesMap,
): PrimitiveParametersValuesMap =>
    Object.fromEntries(
        Object.entries(values).filter(
            (entry): entry is [string, PrimitiveParameterValue] =>
                !isDateRangeParameterValue(entry[1]),
        ),
    );

export const pickDateRangeParameterValues = (
    values: ParametersValuesMap,
): Record<string, DateRangeParameterValue> =>
    Object.fromEntries(
        Object.entries(values).filter(
            (entry): entry is [string, DateRangeParameterValue] =>
                isDateRangeParameterValue(entry[1]),
        ),
    );

type EscapeParameterValueOptions = {
    escapeString?: (value: string) => string;
    allowMixedArrayValues?: false;
};

type EscapeMixedParameterValueOptions = {
    escapeString?: (value: string) => string;
    allowMixedArrayValues: true;
};

export function escapeParameterValue(
    value: unknown,
    options: EscapeMixedParameterValueOptions,
): EscapedParameterValue;
export function escapeParameterValue(
    value: unknown,
    options?: EscapeParameterValueOptions,
): PrimitiveParameterValue;
export function escapeParameterValue(
    value: unknown,
    options:
        | EscapeParameterValueOptions
        | EscapeMixedParameterValueOptions = {},
): EscapedParameterValue {
    const { escapeString, allowMixedArrayValues = false } = options;

    if (typeof value === 'string') {
        return escapeString ? escapeString(value) : value;
    }

    if (typeof value === 'number') {
        return value;
    }

    if (Array.isArray(value)) {
        const hasOnlyStrings = value.every(
            (item): item is string => typeof item === 'string',
        );
        const hasOnlyNumbers = value.every(
            (item): item is number => typeof item === 'number',
        );
        const hasOnlyPrimitiveValues = value.every(
            (item) => typeof item === 'string' || typeof item === 'number',
        );

        if (
            hasOnlyPrimitiveValues &&
            (allowMixedArrayValues || hasOnlyStrings || hasOnlyNumbers)
        ) {
            return value.map((item) =>
                typeof item === 'string' && escapeString
                    ? escapeString(item)
                    : item,
            );
        }

        throw new CompileError(
            allowMixedArrayValues
                ? 'Parameter arrays must contain only strings and numbers'
                : 'Parameter arrays must contain only strings or only numbers',
        );
    }

    throw new CompileError(
        'Parameters must be strings, numbers, or arrays of strings or numbers',
    );
}

export type ParameterDefinitions = Record<string, LightdashProjectParameter>;

// Used in dashbaords where we maybe have properties
// specific to dashbaord tiles
export type DashboardParameterValue = {
    parameterName: string;
    value: ParameterValue;
};

export type DashboardParameters = Record<string, DashboardParameterValue>;
