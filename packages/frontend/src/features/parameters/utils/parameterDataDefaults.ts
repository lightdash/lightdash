import {
    type ApiError,
    type LightdashProjectParameter,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { omit, pickBy } from 'es-toolkit/compat';

/** Per key, the data default the server ran a query with; null: its lookup failed */
export type ParameterDataDefaults = Record<string, ParameterValue | null>;

type DataDefaultInputs = {
    usedValues: ParametersValuesMap | undefined;
    sentValues: ParametersValuesMap;
    excludedKeys: string[];
    definitions: ParameterDefinitions;
};

/** What a query's server looked up: the values it used for data-default keys it was sent none for, or the key its lookup failed for */
export const getParameterDataDefaults = ({
    usedValues,
    sentValues,
    excludedKeys,
    definitions,
    error,
}: DataDefaultInputs & {
    error: Partial<ApiError> | null | undefined;
}): ParameterDataDefaults => {
    const failedKey = error?.error?.data?.parameter;
    if (
        error?.error?.name === 'ParameterError' &&
        typeof failedKey === 'string'
    )
        return { [failedKey]: null };
    return pickBy(
        usedValues,
        (_, key) =>
            Object.hasOwn(definitions, key) &&
            definitions[key].default_from_dimension !== undefined &&
            !Object.hasOwn(sentValues, key) &&
            !excludedKeys.includes(key),
    );
};

/** The definition as a control shows it: a resolved data default reads as its default; never saved or sent */
export const withDataDefault = (
    definition: LightdashProjectParameter,
    value: ParameterValue | null | undefined,
): LightdashProjectParameter =>
    definition.default_from_dimension !== undefined &&
    definition.default === undefined &&
    value !== null &&
    value !== undefined
        ? { ...definition, default: value }
        : definition;

export const isDataDefaultUnavailable = (
    definition: LightdashProjectParameter | undefined,
    value: ParameterValue | null | undefined,
): boolean =>
    definition?.default_from_dimension !== undefined && value === null;

/** Values a tile carries into Explore: its looked-up defaults are left out so Explore looks them up again */
export const withoutDataDefaults = ({
    chartSavedValues,
    ...inputs
}: DataDefaultInputs & {
    chartSavedValues: ParametersValuesMap;
}): ParametersValuesMap | undefined =>
    inputs.usedValues &&
    omit(
        inputs.usedValues,
        Object.keys(
            getParameterDataDefaults({
                ...inputs,
                // An excluded key runs on the chart's saved value; without one the server looks it up
                excludedKeys: inputs.excludedKeys.filter(
                    (key) => chartSavedValues[key] !== undefined,
                ),
                error: null,
            }),
        ),
    );
