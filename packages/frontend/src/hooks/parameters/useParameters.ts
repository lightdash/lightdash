import {
    type ApiError,
    type ApiGetParameterDataDefaultsResults,
    type ApiGetProjectParametersResults,
    type LightdashProjectParameter,
} from '@lightdash/common';
import { useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { type LightdashApi } from '../../api';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';

// A data default (`default_from_dimension`) the server could not resolve for this viewer
export const isDataDefaultUnavailable = (
    parameter: LightdashProjectParameter,
): boolean =>
    parameter.default_from_dimension !== undefined &&
    parameter.default === undefined;

const toNamesQuery = (names: string[]) =>
    names.map((n) => `names=${encodeURIComponent(n)}`).join('&');

// Fills `default` of each data-default parameter with the value the server resolves for this viewer
const withDataDefaults = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    parameters: ApiGetProjectParametersResults,
): Promise<ApiGetProjectParametersResults> => {
    const names = Object.keys(parameters).filter(
        (name) => parameters[name].default_from_dimension !== undefined,
    );
    if (names.length === 0) return parameters;
    const dataDefaults = await lightdashApi<ApiGetParameterDataDefaultsResults>(
        {
            url: `/projects/${projectUuid}/parameters/data-defaults?${toNamesQuery(names)}`,
            method: 'GET',
            body: undefined,
            version: 'v2',
        },
    ).catch((): ApiGetParameterDataDefaultsResults => ({}));
    return Object.fromEntries(
        Object.entries(parameters).map(([name, parameter]) => {
            const value = dataDefaults[name];
            return [
                name,
                value === null || value === undefined
                    ? parameter
                    : { ...parameter, default: value },
            ];
        }),
    );
};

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
            ? `/projects/${projectUuid}/parameters?${toNamesQuery(
                  parameterReferences,
              )}`
            : `/projects/${projectUuid}/parameters`,
        method: 'GET',
        body: undefined,
        version: 'v2',
    });
    return withDataDefaults(lightdashApi, projectUuid, parameters);
};

export const useParameters = (
    projectUuid: string | undefined,
    parameterReferences: string[] | undefined,
    useQueryOptions?: UseQueryOptions<ApiGetProjectParametersResults, ApiError>,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ApiGetProjectParametersResults, ApiError>({
        queryKey: ['parameters', projectUuid, parameterReferences],
        queryFn: () =>
            getParameters(lightdashApi, projectUuid!, parameterReferences),
        enabled: !!projectUuid,
        keepPreviousData: true,
        ...useQueryOptions,
    });
};
