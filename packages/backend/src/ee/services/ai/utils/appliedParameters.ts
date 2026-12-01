import {
    getAvailableParametersFromTables,
    getExploreParameterDefinitions,
    getQueryParameterReferences,
    getReferencedParameterDefinitions,
    isRelativeParameterDefault,
    resolveParameterDefault,
    type Explore,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type QueryParameterScope,
    type ToolRunQueryAppliedParameters,
} from '@lightdash/common';
import type { GetExploreFn } from '../types/aiAgentDependencies';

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
            const value = resolveParameterDefault(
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
            // Data defaults are already resolved into `default` (withResolvedDataDefaults)
            definitions[name].default === undefined,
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
): string =>
    renderAppliedParameters(
        getAppliedParameters(
            explore,
            projectParameterDefinitions,
            query,
            provided,
            queryTimezone,
        ),
    );

/**
 * The named explores with their model-level data defaults resolved for the viewer (through
 * `getExplore`), so applied parameters report them. Listing explores never resolves them.
 */
export const withQueriedExploreDataDefaults = (
    explores: Explore[],
    exploreNames: string[],
    getExplore: GetExploreFn,
): Promise<Explore[]> =>
    Promise.all(
        explores.map((explore) =>
            exploreNames.includes(explore.name) &&
            Object.values(
                getAvailableParametersFromTables(Object.values(explore.tables)),
            ).some(
                (definition) => definition.default_from_dimension !== undefined,
            )
                ? getExplore({ table: explore.name })
                : explore,
        ),
    );
