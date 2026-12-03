import {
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
};

/**
 * Definitions with each data default (`default_from_dimension`) set to the value the first
 * run that used it ran with. Without one it has no default, and is marked unavailable once
 * a run that references it finished without a value.
 */
export const withExecutedDataDefaults = (
    definitions: ParameterDefinitions,
    runs: ParameterRun[],
): ParameterDefinitions =>
    Object.fromEntries(
        Object.entries(definitions).map(([name, definition]) => {
            if (definition.default_from_dimension === undefined)
                return [name, definition];
            const { default: staticDefault, ...withoutDefault } = definition;
            const run = runs.find(({ usedValues }) =>
                Object.hasOwn(usedValues, name),
            );
            if (run)
                return [
                    name,
                    { ...withoutDefault, default: run.usedValues[name] },
                ];
            const marked: ExecutedParameterDefinition = runs.some(
                ({ references }) => references.includes(name),
            )
                ? { ...withoutDefault, dataDefaultUnavailable: true }
                : withoutDefault;
            return [name, marked];
        }),
    );
