import {
    type ApiError,
    type LightdashProjectParameter,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { omit } from 'es-toolkit/compat';

/** Per key, the data default the server ran a query with; null: its lookup failed */
export type ParameterDataDefaults = Record<string, ParameterValue | null>;

/** What a query's server resolved itself: the values it used for keys it was sent none for, or the key its lookup failed for */
export const getParameterDataDefaults = (
    usedValues: ParametersValuesMap | undefined,
    sentValues: ParametersValuesMap,
    error: Partial<ApiError> | null | undefined,
    excludedKeys: string[] = [],
): ParameterDataDefaults => {
    const failedKey = error?.error?.data?.parameter;
    if (
        error?.error?.name === 'ParameterError' &&
        typeof failedKey === 'string'
    )
        return { [failedKey]: null };
    return omit(usedValues ?? {}, [
        ...Object.keys(sentValues),
        ...excludedKeys,
    ]);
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

/** Values to carry into Explore: looked-up defaults are left out so Explore looks them up again */
export const withoutDataDefaults = (
    values: ParametersValuesMap | undefined,
    dataDefaults: ParameterDataDefaults,
): ParametersValuesMap | undefined =>
    values && omit(values, Object.keys(dataDefaults));
