import {
    type ApiError,
    type LightdashProjectParameter,
    type ParameterDefinitions,
    type ParametersValuesMap,
} from '@lightdash/common';

// Frontend-only marker, kept on copies of the definition
type ExecutedParameterDefinition = LightdashProjectParameter & {
    dataDefaultUnavailable?: true;
};

export const isDataDefaultUnavailable = (
    parameter: LightdashProjectParameter,
): boolean =>
    (parameter as ExecutedParameterDefinition).dataDefaultUnavailable === true;

/** A finished query: the parameters it references and the values it ran with. */
export type ParameterRun = {
    references: string[];
    usedValues: ParametersValuesMap;
    // Keys it says nothing about the data default for: the request sent them, or it failed before resolving them
    ignoredKeys: string[];
    // Data defaults whose lookup failed, so the query never ran; empty for a successful run
    failedDataDefaults: string[];
};

// A query refused because the lookup of this parameter's data default failed
export const getFailedDataDefault = (
    error: Partial<ApiError> | null | undefined,
): string | null => {
    const { parameter, source } = error?.error?.data ?? {};
    return error?.error?.name === 'ParameterError' &&
        typeof parameter === 'string' &&
        typeof source === 'string'
        ? parameter
        : null;
};

// A SQL query refused for parameters it found no value for, data defaults included
export const getMissingParameterReferences = (
    error: Partial<ApiError> | null | undefined,
): string[] | null => {
    const missing = error?.error?.data?.missingReferences;
    return error?.error?.name === 'ParameterError' && Array.isArray(missing)
        ? missing
        : null;
};

// Each data default as the first run's used value; with none, unavailable once its lookup failed or a referencing run finished
export const withExecutedDataDefaults = (
    definitions: ParameterDefinitions,
    runs: ParameterRun[],
): ParameterDefinitions =>
    Object.fromEntries(
        Object.entries(definitions).map(([name, definition]) => {
            if (definition.default_from_dimension === undefined)
                return [name, definition];
            const { default: staticDefault, ...withoutDefault } = definition;
            const evidence = runs.filter(
                ({ ignoredKeys }) => !ignoredKeys.includes(name),
            );
            const run = evidence.find(({ usedValues }) =>
                Object.hasOwn(usedValues, name),
            );
            if (run)
                return [
                    name,
                    { ...withoutDefault, default: run.usedValues[name] },
                ];
            // A failed run resolved nothing, so it says nothing of the other keys it references
            const marked: ExecutedParameterDefinition = evidence.some(
                ({ references, failedDataDefaults }) =>
                    failedDataDefaults.length > 0
                        ? failedDataDefaults.includes(name)
                        : references.includes(name),
            )
                ? { ...withoutDefault, dataDefaultUnavailable: true }
                : withoutDefault;
            return [name, marked];
        }),
    );
