import {
    type SearchFilters,
    type SearchResults,
    type SearchSource,
    type TrackSearchResultOpened,
} from '@lightdash/common';
import { isNil, omitBy } from 'es-toolkit/compat';
import { type LightdashApi } from '../../../api';

export const getSearchResults = async (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        query,
        filters,
        source,
        searchSessionId,
    }: {
        projectUuid: string;
        query: string;
        source: SearchSource;
        filters?: SearchFilters;
        searchSessionId?: string;
    },
) => {
    const sanitisedFilters = omitBy(filters, isNil);
    const params = new URLSearchParams({
        ...Object.fromEntries(
            Object.entries(sanitisedFilters).map(([key, value]) => [
                key,
                String(value),
            ]),
        ),
        source,
        ...(searchSessionId ? { searchSessionId } : {}),
    });

    return lightdashApi<SearchResults>({
        url: `/projects/${projectUuid}/search/${encodeURIComponent(
            query,
        )}?${params.toString()}`,
        method: 'GET',
        body: undefined,
    });
};

export const trackSearchResultOpened = async (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        ...payload
    }: TrackSearchResultOpened & {
        projectUuid: string;
    },
) =>
    lightdashApi<null>({
        url: `/projects/${projectUuid}/search/opened`,
        method: 'POST',
        body: JSON.stringify(payload),
    });
