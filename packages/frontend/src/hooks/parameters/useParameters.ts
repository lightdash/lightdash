import {
    withResolvedDataDefaults,
    type ApiError,
    type ApiGetParameterDataDefaultsResults,
    type ApiGetProjectParametersResults,
    type LightdashProjectParameter,
    type ParameterDefinitions,
} from '@lightdash/common';
import { useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { useMemo } from 'react';
import { type LightdashApi } from '../../api';
import useEmbed from '../../ee/providers/Embed/useEmbed';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';

// Definitions whose data default was looked up and came back empty, or whose request failed
const unavailableDataDefaults = new WeakSet<LightdashProjectParameter>();

// Only a lookup that ran marks a definition; raw definitions (nothing looked up) never show the error
export const isDataDefaultUnavailable = (
    parameter: LightdashProjectParameter,
): boolean => unavailableDataDefaults.has(parameter);

const applyDataDefaults = (
    definitions: ParameterDefinitions,
    dataDefaults: ApiGetParameterDataDefaultsResults,
): ParameterDefinitions => {
    const resolved = withResolvedDataDefaults(definitions, dataDefaults);
    Object.entries(dataDefaults).forEach(([name, value]) => {
        if (value === null && resolved[name]) {
            unavailableDataDefaults.add(resolved[name]);
        }
    });
    return resolved;
};

const toQuery = (key: string, values: string[]) =>
    values.map((v) => `${key}=${encodeURIComponent(v)}`).join('&');

const getDataDefaultNames = (definitions: ParameterDefinitions) =>
    Object.keys(definitions).filter(
        (name) => definitions[name].default_from_dimension !== undefined,
    );

// A failed request counts as every lookup failing, so controls show the error
const fetchDataDefaults = (
    lightdashApi: LightdashApi,
    projectUuid: string,
    names: string[],
    exploreNames: string[],
): Promise<ApiGetParameterDataDefaultsResults> =>
    lightdashApi<ApiGetParameterDataDefaultsResults>({
        url: `/projects/${projectUuid}/parameters/data-defaults?${[
            toQuery('names', names),
            toQuery('exploreNames', exploreNames),
        ]
            .filter(Boolean)
            .join('&')}`,
        method: 'GET',
        body: undefined,
        version: 'v2',
    }).catch(
        (): ApiGetParameterDataDefaultsResults =>
            Object.fromEntries(names.map((name) => [name, null])),
    );

const getParameters = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    parameterReferences: string[] | undefined,
): Promise<ApiGetProjectParametersResults> => {
    if (parameterReferences && parameterReferences.length === 0) {
        return {};
    }
    const parameters = await lightdashApi<ApiGetProjectParametersResults>({
        url: parameterReferences
            ? `/projects/${projectUuid}/parameters?${toQuery(
                  'names',
                  parameterReferences,
              )}`
            : `/projects/${projectUuid}/parameters`,
        method: 'GET',
        body: undefined,
        version: 'v2',
    });
    // Only named (referenced) parameters look their data defaults up; a full listing doesn't
    const names = parameterReferences ? getDataDefaultNames(parameters) : [];
    return names.length === 0
        ? parameters
        : applyDataDefaults(
              parameters,
              await fetchDataDefaults(lightdashApi, projectUuid, names, []),
          );
};

export const useParameters = (
    projectUuid: string | undefined,
    parameterReferences: string[] | undefined,
    useQueryOptions?: UseQueryOptions<ApiGetProjectParametersResults, ApiError>,
) => {
    const lightdashApi = useLightdashApi();
    // Data defaults are per viewer, so a rotated embed token never reuses another's values
    const { embedToken } = useEmbed();
    return useQuery<ApiGetProjectParametersResults, ApiError>({
        queryKey: ['parameters', projectUuid, parameterReferences, embedToken],
        queryFn: () =>
            getParameters(lightdashApi, projectUuid!, parameterReferences),
        enabled: !!projectUuid,
        keepPreviousData: true,
        ...useQueryOptions,
    });
};

/**
 * An explore's model-level definitions with their data defaults resolved for this viewer,
 * or undefined while those values load (callers wait rather than show an empty default).
 */
export const useExploreParameterDataDefaults = (
    projectUuid: string | undefined,
    exploreName: string | undefined,
    definitions: ParameterDefinitions,
): ParameterDefinitions | undefined => {
    const lightdashApi = useLightdashApi();
    const { embedToken } = useEmbed();
    const names = useMemo(
        () => getDataDefaultNames(definitions),
        [definitions],
    );
    const { data } = useQuery<ApiGetParameterDataDefaultsResults, ApiError>({
        queryKey: [
            'parameterDataDefaults',
            projectUuid,
            exploreName,
            names,
            embedToken,
        ],
        queryFn: () =>
            fetchDataDefaults(lightdashApi, projectUuid!, names, [
                exploreName!,
            ]),
        enabled: !!projectUuid && !!exploreName && names.length > 0,
    });
    return useMemo(() => {
        if (names.length === 0) return definitions;
        return data ? applyDataDefaults(definitions, data) : undefined;
    }, [data, definitions, names]);
};
