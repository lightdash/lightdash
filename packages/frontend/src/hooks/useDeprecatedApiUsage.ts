import {
    type ApiError,
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageCredentialCall,
    type DeprecatedApiUsageCredentialFix,
    type DeprecatedApiUsageFilterOptions,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsagePeriod,
    type DeprecatedApiUsageSort,
    type KnexPaginatedData,
} from '@lightdash/common';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';

const BASE_URL = '/org/deprecated-api-usage';
const QUERY_KEY = 'deprecated-api-usage';

const appendFilters = (
    params: URLSearchParams,
    filters: DeprecatedApiUsageFilters,
): void => {
    const search = filters.search.trim();
    if (search !== '') params.set('search', search);
    filters.removalStatuses.forEach((value) =>
        params.append('removalStatuses', value),
    );
    filters.authTypes.forEach((value) => params.append('authTypes', value));
    filters.projects.forEach((value) => params.append('projects', value));
    filters.requestMethods.forEach((value) =>
        params.append('requestMethods', value),
    );
};

const getNextPageParam = (
    lastPage: KnexPaginatedData<unknown>,
): number | undefined => {
    const { pagination } = lastPage;
    return pagination && pagination.page < pagination.totalPageCount
        ? pagination.page + 1
        : undefined;
};

type ListArgs = {
    period: DeprecatedApiUsagePeriod;
    filters: DeprecatedApiUsageFilters;
    pageSize: number;
};

export const useInfiniteDeprecatedApiUsageCredentials = ({
    period,
    filters,
    sort,
    pageSize,
}: ListArgs & { sort: DeprecatedApiUsageSort }) => {
    const lightdashApi = useLightdashApi();
    return useInfiniteQuery<
        KnexPaginatedData<DeprecatedApiUsageCredential[]>,
        ApiError
    >({
        queryKey: [QUERY_KEY, 'credentials', period, filters, sort, pageSize],
        queryFn: ({ pageParam }) => {
            const params = new URLSearchParams({
                periodDays: String(period),
                sortBy: sort.field,
                sortDirection: sort.desc ? 'desc' : 'asc',
                page: String(pageParam ?? 1),
                pageSize: String(pageSize),
            });
            appendFilters(params, filters);
            return lightdashApi<
                KnexPaginatedData<DeprecatedApiUsageCredential[]>
            >({
                url: `${BASE_URL}/credentials?${params.toString()}`,
                method: 'GET',
                body: undefined,
            });
        },
        getNextPageParam,
        // The current rows stay up while a new sort or filter loads.
        keepPreviousData: true,
    });
};

export const useInfiniteDeprecatedApiUsageCredentialCalls = ({
    credentialId,
    period,
    filters,
    pageSize,
}: ListArgs & { credentialId: string }) => {
    const lightdashApi = useLightdashApi();
    return useInfiniteQuery<
        KnexPaginatedData<DeprecatedApiUsageCredentialCall[]>,
        ApiError
    >({
        queryKey: [
            QUERY_KEY,
            'credential-calls',
            credentialId,
            period,
            filters,
            pageSize,
        ],
        queryFn: ({ pageParam }) => {
            const params = new URLSearchParams({
                periodDays: String(period),
                page: String(pageParam ?? 1),
                pageSize: String(pageSize),
            });
            appendFilters(params, filters);
            return lightdashApi<
                KnexPaginatedData<DeprecatedApiUsageCredentialCall[]>
            >({
                url: `${BASE_URL}/credentials/${encodeURIComponent(credentialId)}/calls?${params.toString()}`,
                method: 'GET',
                body: undefined,
            });
        },
        getNextPageParam,
    });
};

export const useDeprecatedApiUsageCredentialFixes = ({
    credentialId,
    period,
}: {
    credentialId: string;
    period: DeprecatedApiUsagePeriod;
}) => {
    const lightdashApi = useLightdashApi();
    return useQuery<DeprecatedApiUsageCredentialFix[], ApiError>({
        queryKey: [QUERY_KEY, 'credential-fixes', credentialId, period],
        queryFn: () =>
            lightdashApi<DeprecatedApiUsageCredentialFix[]>({
                url: `${BASE_URL}/credentials/${encodeURIComponent(credentialId)}/fixes?periodDays=${period}`,
                method: 'GET',
                body: undefined,
            }),
    });
};

export const useDeprecatedApiUsageFilterOptions = (
    period: DeprecatedApiUsagePeriod,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<DeprecatedApiUsageFilterOptions, ApiError>({
        queryKey: [QUERY_KEY, 'filter-options', period],
        queryFn: () =>
            lightdashApi<DeprecatedApiUsageFilterOptions>({
                url: `${BASE_URL}/filter-options?periodDays=${period}`,
                method: 'GET',
                body: undefined,
            }),
        keepPreviousData: true,
    });
};
