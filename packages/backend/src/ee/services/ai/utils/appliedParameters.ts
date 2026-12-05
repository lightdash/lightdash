import {
    getDefaultStartOfWeek,
    getExploreParameterDefinitions,
    getQueryParameterReferences,
    getReferencedParameterDefinitions,
    hasUsableParameterDefault,
    isRelativeParameterDefault,
    resolveParameterDefaultAsPrimitive,
    type Explore,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type QueryParameterScope,
    type ToolRunQueryAppliedParameters,
    type WeekDay,
} from '@lightdash/common';

/** Each explore's connection week start; a missing or null entry means none is configured. */
export type StartOfWeekByExplore = Readonly<Record<string, WeekDay | null>>;

/** The explore connection's week start, else its warehouse default, as date filters do. */
export const getExploreStartOfWeek = (
    explore: Pick<Explore, 'name' | 'targetDatabase'>,
    startOfWeekByExplore: StartOfWeekByExplore,
): WeekDay =>
    startOfWeekByExplore[explore.name] ??
    getDefaultStartOfWeek(explore.targetDatabase);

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
    startOfWeekByExplore: StartOfWeekByExplore,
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
            return value === undefined ? [] : [[name, value] as const];
        }),
    );
    const defaulted = Object.fromEntries(
        referenced.flatMap((name) => {
            if (provided?.[name] !== undefined) return [];
            const value = resolveParameterDefaultAsPrimitive(
                definitions[name],
                new Date(),
                queryTimezone,
                getExploreStartOfWeek(explore, startOfWeekByExplore),
            );
            return value !== undefined ? [[name, value] as const] : [];
        }),
    );
    const unset = referenced.filter(
        (name) =>
            provided?.[name] === undefined &&
            !hasUsableParameterDefault(definitions[name]),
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
    startOfWeekByExplore: StartOfWeekByExplore,
): string =>
    renderAppliedParameters(
        getAppliedParameters(
            explore,
            projectParameterDefinitions,
            query,
            provided,
            queryTimezone,
            startOfWeekByExplore,
        ),
    );
