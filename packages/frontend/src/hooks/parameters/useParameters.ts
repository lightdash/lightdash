import {
    withResolvedDataDefaults,
    type ApiError,
    type ApiGetParameterDataDefaultsResults,
    type ApiGetProjectParametersResults,
    type LightdashProjectParameter,
    type ParameterDefinitions,
    type ParametersValuesMap,
} from '@lightdash/common';
import { useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { omit } from 'es-toolkit/compat';
import { useEffect, useMemo, useRef } from 'react';
import { type LightdashApi } from '../../api';
import useEmbed from '../../ee/providers/Embed/useEmbed';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';

// Only a lookup that ran marks a definition; raw definitions (nothing looked up) never show the error
export const isDataDefaultUnavailable = (
    parameter: LightdashProjectParameter,
): boolean => parameter.dataDefaultUnavailable === true;

const EMPTY_VALUES: ParametersValuesMap = {};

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
    // Other parameters' current values, so the lookup matches what the query runs with
    parameterValues: ParametersValuesMap,
): Promise<ApiGetParameterDataDefaultsResults> =>
    lightdashApi<ApiGetParameterDataDefaultsResults>({
        url: `/projects/${projectUuid}/parameters/data-defaults?${[
            toQuery('names', names),
            toQuery('exploreNames', exploreNames),
            Object.keys(parameterValues).length > 0
                ? toQuery('parameters', [JSON.stringify(parameterValues)])
                : '',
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
    parameterValues: ParametersValuesMap,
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
        : withResolvedDataDefaults(
              parameters,
              await fetchDataDefaults(
                  lightdashApi,
                  projectUuid,
                  names,
                  [],
                  omit(parameterValues, names),
              ),
          );
};

export const useParameters = (
    projectUuid: string | undefined,
    parameterReferences: string[] | undefined,
    useQueryOptions?: UseQueryOptions<ApiGetProjectParametersResults, ApiError>,
    // Current values of the controls, so data defaults match the query's
    parameterValues: ParametersValuesMap = EMPTY_VALUES,
) => {
    const lightdashApi = useLightdashApi();
    // Data defaults are per viewer, so a rotated embed token never reuses another's values
    const { embedToken } = useEmbed();
    const query = useQuery<ApiGetProjectParametersResults, ApiError>({
        queryKey: [
            'parameters',
            projectUuid,
            parameterReferences,
            embedToken,
            parameterValues,
        ],
        queryFn: () =>
            getParameters(
                lightdashApi,
                projectUuid!,
                parameterReferences,
                parameterValues,
            ),
        enabled: !!projectUuid,
        keepPreviousData: true,
        ...useQueryOptions,
    });
    // Previous data is kept only for the same viewer; another token's values never show while pending
    const dataViewerRef = useRef(embedToken);
    useEffect(() => {
        if (query.data !== undefined && !query.isPreviousData) {
            dataViewerRef.current = embedToken;
        }
    }, [query.data, query.isPreviousData, embedToken]);
    return query.isPreviousData && dataViewerRef.current !== embedToken
        ? { ...query, data: undefined }
        : query;
};

/**
 * An explore's model-level definitions with the data defaults its query references resolved
 * for this viewer, or undefined while those values load (callers wait rather than show an empty default).
 */
export const useExploreParameterDataDefaults = (
    projectUuid: string | undefined,
    exploreName: string | undefined,
    definitions: ParameterDefinitions,
    // Only these parameters' data defaults are looked up (null: every one); others stay as defined
    parameterReferences: string[] | null,
    parameterValues: ParametersValuesMap = EMPTY_VALUES,
): ParameterDefinitions | undefined => {
    const lightdashApi = useLightdashApi();
    const { embedToken } = useEmbed();
    const names = useMemo(
        () =>
            getDataDefaultNames(definitions).filter(
                (name) =>
                    parameterReferences === null ||
                    parameterReferences.includes(name),
            ),
        [definitions, parameterReferences],
    );
    const otherValues = useMemo(
        () => omit(parameterValues, names),
        [parameterValues, names],
    );
    const { data } = useQuery<ApiGetParameterDataDefaultsResults, ApiError>({
        queryKey: [
            'parameterDataDefaults',
            projectUuid,
            exploreName,
            names,
            embedToken,
            otherValues,
        ],
        queryFn: () =>
            fetchDataDefaults(
                lightdashApi,
                projectUuid!,
                names,
                [exploreName!],
                otherValues,
            ),
        enabled: !!projectUuid && !!exploreName && names.length > 0,
    });
    return useMemo(() => {
        if (names.length === 0) return definitions;
        return data ? withResolvedDataDefaults(definitions, data) : undefined;
    }, [data, definitions, names]);
};
