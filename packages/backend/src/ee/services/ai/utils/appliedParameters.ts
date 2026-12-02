import {
    getExploreParameterDefinitions,
    getQueryParameterReferences,
    getReferencedExploreParameterDefinitions,
    getReferencedParameterDefinitions,
    isRelativeParameterDefault,
    resolveParameterDefault,
    type Explore,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type QueryParameterScope,
    type ToolRunQueryAppliedParameters,
} from '@lightdash/common';
import type { ResolveParameterDataDefaultsFn } from '../types/aiAgentDependencies';

// Defaults other than `today` or relative ones ignore the timezone, so skip the lookup for them.
export const getQueryTimezoneIfNeeded = async (
    projectParameterDefinitions: ParameterDefinitions,
    explores: Explore[],
    getQueryTimezone: () => Promise<string>,
): Promise<string> =>
    [
        ...Object.values(projectParameterDefinitions),
        ...explores.flatMap((explore) =>
            Object.values(getExploreParameterDefinitions(explore)),
        ),
    ].some(isRelativeParameterDefault)
        ? getQueryTimezone()
        : 'UTC';

export const getAppliedParameters = (
    explore: Explore,
    projectParameterDefinitions: ParameterDefinitions,
    query: QueryParameterScope,
    provided: ParametersValuesMap | null,
    queryTimezone: string,
    // Looked-up data defaults (`default_from_dimension`); these win over a static default
    dataDefaults: ParametersValuesMap,
): ToolRunQueryAppliedParameters | null => {
    const definitions = getReferencedParameterDefinitions(
        {
            ...projectParameterDefinitions,
            ...getExploreParameterDefinitions(explore),
        },
        getQueryParameterReferences(explore, query),
    );
    const referenced = Object.keys(definitions);
    if (referenced.length === 0) return null;
    const applied = Object.fromEntries(
        referenced.flatMap((name) => {
            const value = provided?.[name];
            return value !== undefined ? [[name, value] as const] : [];
        }),
    );
    const defaulted = Object.fromEntries(
        referenced.flatMap((name) => {
            if (provided?.[name] !== undefined) return [];
            const value = definitions[name].default_from_dimension
                ? dataDefaults[name]
                : resolveParameterDefault(
                      definitions[name],
                      new Date(),
                      queryTimezone,
                  );
            return value !== undefined ? [[name, value] as const] : [];
        }),
    );
    const unset = referenced.filter(
        (name) =>
            provided?.[name] === undefined &&
            (definitions[name].default_from_dimension
                ? dataDefaults[name] === undefined
                : definitions[name].default === undefined),
    );
    return { applied, defaulted, unset };
};

export const renderAppliedParameters = (
    parameters: ToolRunQueryAppliedParameters | null,
): string => {
    if (parameters === null) return '';
    const { applied, defaulted, unset } = parameters;
    const parts = [
        Object.keys(applied).length > 0
            ? `set explicitly: ${JSON.stringify(applied)}`
            : null,
        Object.keys(defaulted).length > 0
            ? `resolved to defaults: ${JSON.stringify(defaulted)}`
            : null,
        unset.length > 0 ? `unset with no default: ${unset.join(', ')}` : null,
    ].filter((part): part is string => part !== null);
    return parts.length > 0
        ? ` Parameter values this query ran with — ${parts.join('; ')}.`
        : '';
};

// The parameter state a query actually ran with — explicit vs
// default-resolved vs unset-with-no-default — so results never hide it.
export const summarizeAppliedParameters = (
    explore: Explore,
    projectParameterDefinitions: ParameterDefinitions,
    query: QueryParameterScope,
    provided: ParametersValuesMap | null,
    queryTimezone: string,
    dataDefaults: ParametersValuesMap,
): string =>
    renderAppliedParameters(
        getAppliedParameters(
            explore,
            projectParameterDefinitions,
            query,
            provided,
            queryTimezone,
            dataDefaults,
        ),
    );

/**
 * Looks up the data defaults of parameters the queried explores reference and the query
 * leaves unset, for the applied-parameters report. Only the query path calls it.
 */
export const resolveQueriedDataDefaults = (
    explores: Explore[],
    projectParameterDefinitions: ParameterDefinitions,
    provided: ParametersValuesMap | null,
    resolve: ResolveParameterDataDefaultsFn,
): Promise<ParametersValuesMap> => {
    const lookups = Object.fromEntries(
        explores.flatMap((explore) =>
            Object.entries(
                getReferencedExploreParameterDefinitions(
                    explore,
                    projectParameterDefinitions,
                ),
            ).filter(
                ([name, definition]) =>
                    definition.default_from_dimension !== undefined &&
                    provided?.[name] === undefined,
            ),
        ),
    );
    return Object.keys(lookups).length > 0
        ? resolve(lookups, provided ?? {})
        : Promise.resolve({});
};
