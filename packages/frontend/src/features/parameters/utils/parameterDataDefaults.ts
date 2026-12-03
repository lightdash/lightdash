import {
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';

/** A parameter's value looked up from its data; never saved, it sits under every other value */
export type ParameterDataDefault =
    | { status: 'loading' }
    | { status: 'ready'; value: ParameterValue }
    | { status: 'unavailable' };

export type ParameterDataDefaults = Record<string, ParameterDataDefault>;

/** As the server decides it: only null and undefined are no value, so `''`, `[]` and `0` are */
export const hasParameterValue = (value: ParameterValue | null | undefined) =>
    value !== null && value !== undefined;

/** The values with each ready data default under them */
export const withParameterDataDefaults = (
    values: Record<string, ParameterValue | null | undefined>,
    dataDefaults: ParameterDataDefaults,
): ParametersValuesMap =>
    Object.entries(dataDefaults).reduce<ParametersValuesMap>(
        (acc, [key, dataDefault]) =>
            dataDefault.status === 'ready' && !hasParameterValue(values[key])
                ? { ...acc, [key]: dataDefault.value }
                : acc,
        Object.fromEntries(
            Object.entries(values).filter(([, value]) =>
                hasParameterValue(value),
            ),
        ) as ParametersValuesMap,
    );
