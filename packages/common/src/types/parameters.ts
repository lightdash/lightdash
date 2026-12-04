import { CompileError } from './errors';
import { type FilterOperator, type UnitOfTime } from './filter';
import type { LightdashProjectParameter } from './lightdashProjectConfig';

export type DateRangeUnit =
    | UnitOfTime.days
    | UnitOfTime.weeks
    | UnitOfTime.months
    | UnitOfTime.quarters
    | UnitOfTime.years;

/** A `date_range` parameter's value: one date filter rule, without its target. */
export type DateRangeParameterValue =
    | {
          operator: FilterOperator.IN_THE_PAST | FilterOperator.IN_THE_NEXT;
          values: [number];
          settings: { unitOfTime: DateRangeUnit; completed: boolean };
      }
    | {
          operator: FilterOperator.IN_THE_CURRENT;
          values: [1];
          settings: { unitOfTime: DateRangeUnit };
      }
    | {
          operator: FilterOperator.IN_BETWEEN;
          values: [string, string];
          settings: null;
      };

export type ParameterValue = string | number | string[] | number[];
export type EscapedParameterValue = string | number | Array<string | number>;

// Used anywhere we have parameters
export type ParametersValuesMap = Record<string, ParameterValue>;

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
): ParameterValue;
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
