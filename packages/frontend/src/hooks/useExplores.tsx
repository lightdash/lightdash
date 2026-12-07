import {
    type ApiError,
    type ApiExploresResults,
    type SummaryExplore,
} from '@lightdash/common';
import {
    useQuery,
    type UseQueryOptions,
    type UseQueryResult,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import { type LightdashApi } from '../api';
import useIsEmbedded from '../ee/providers/Embed/useIsEmbedded';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import { useIndividualDbtSourceCompileEnabled } from './useIndividualDbtSourceCompileEnabled';
import { useProjectDbtSources } from './useProjectDbtSources';
import useQueryError from './useQueryError';

export type ListedExplore = SummaryExplore & {
    sourceName?: string;
    listLabel?: string;
};

const getExplores = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    filtered?: boolean,
    includePreAggregates?: boolean,
) =>
    lightdashApi<ApiExploresResults>({
        url: `/projects/${projectUuid}/explores?filtered=${
            filtered ? 'true' : 'false'
        }&includePreAggregates=${includePreAggregates ? 'true' : 'false'}`,
        method: 'GET',
        body: undefined,
    });

export const useExplores = (
    projectUuid: string | undefined,
    filtered?: boolean,
    includePreAggregates?: boolean,
    useQueryFetchOptions?: UseQueryOptions<ApiExploresResults, ApiError>,
): UseQueryResult<ListedExplore[], ApiError> => {
    const lightdashApi = useLightdashApi();
    const setErrorResponse = useQueryError();
    const queryKey = [
        'tables',
        projectUuid,
        filtered ? 'filtered' : 'all',
        includePreAggregates ? 'with-pre-aggregates' : 'without-pre-aggregates',
    ];
    const individualCompile = useIndividualDbtSourceCompileEnabled();
    const isEmbedded = useIsEmbedded();
    const { data: sources } = useProjectDbtSources(
        individualCompile &&
            !isEmbedded &&
            useQueryFetchOptions?.enabled !== false
            ? projectUuid
            : undefined,
    );
    const select = useQueryFetchOptions?.select;
    const withSourceLabels = useCallback(
        (results: ApiExploresResults): ListedExplore[] => {
            const explores = select?.(results) ?? results;
            if (!individualCompile || !sources || sources.length < 2)
                return explores;

            const sourceNames = new Map(
                sources.map(({ projectDbtSourceUuid, name }) => [
                    projectDbtSourceUuid,
                    name,
                ]),
            );
            const labelsSeen = new Set<string>();
            const duplicateLabels = new Set<string>();
            for (const { label, name } of explores) {
                const text = label || name;
                if (labelsSeen.has(text)) duplicateLabels.add(text);
                labelsSeen.add(text);
            }

            return explores.map((explore) => {
                const { dbtSourceUuid } = explore;
                const sourceName = dbtSourceUuid
                    ? sourceNames.get(dbtSourceUuid)
                    : undefined;
                if (!sourceName) return explore;
                const label = explore.label || explore.name;
                return {
                    ...explore,
                    sourceName,
                    listLabel: duplicateLabels.has(label)
                        ? `${label} · ${sourceName}`
                        : label,
                };
            });
        },
        [individualCompile, select, sources],
    );
    return useQuery<ApiExploresResults, ApiError, ListedExplore[]>({
        queryKey,
        queryFn: () =>
            getExplores(
                lightdashApi,
                projectUuid!,
                filtered,
                includePreAggregates,
            ),
        onError: (result) => setErrorResponse(result),
        retry: false,
        enabled: !!projectUuid,
        ...useQueryFetchOptions,
        select: withSourceLabels,
    });
};
