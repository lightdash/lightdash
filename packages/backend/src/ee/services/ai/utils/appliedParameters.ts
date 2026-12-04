import {
    getExploreParameterDefinitions,
    getQueryParameterReferences,
    getReferencedParameterDefinitions,
    hasParameterDefault,
    isRelativeParameterDefault,
    resolveParameterDefault,
    type Explore,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type QueryParameterScope,
    type ToolRunQueryAppliedParameters,
} from '@lightdash/common';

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
    // Values the executed query reported, which carry looked-up data defaults.
    used: ParametersValuesMap | null = null,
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
            const value =
                resolveParameterDefault(
                    definitions[name],
                    new Date(),
                    queryTimezone,
                ) ??
                (definitions[name].default_from_dimension !== undefined
                    ? used?.[name]
                    : undefined);
            return value !== undefined ? [[name, value] as const] : [];
        }),
    );
    const unset = referenced.filter(
        (name) =>
            provided?.[name] === undefined &&
            !hasParameterDefault(definitions[name]),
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

/** Notes the looked-up data defaults a SQL query ran with; static defaults stay unreported. */
export const renderSqlDataDefaults = (
    definitions: ParameterDefinitions,
    used: ParametersValuesMap,
): string => {
    const defaulted = Object.fromEntries(
        Object.entries(used).filter(
            ([name]) => definitions[name]?.default_from_dimension !== undefined,
        ),
    );
    return Object.keys(defaulted).length === 0
        ? ''
        : renderAppliedParameters({ applied: {}, defaulted, unset: [] });
};
