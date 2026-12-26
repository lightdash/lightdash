import {
    PrivateReleasesResultsSchema,
    type PrivateReleasesResults,
} from '@lightdash/common';
import { useQuery } from '@tanstack/react-query';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

export function useReleases() {
    const lightdashApi = useLightdashApi();
    return useQuery({
        queryKey: ['private-releases'],
        queryFn: async () =>
            PrivateReleasesResultsSchema.parse(
                await lightdashApi<PrivateReleasesResults>({
                    url: '/org/releases',
                    method: 'GET',
                    body: undefined,
                    version: 'v1',
                }),
            ),
        retry: false,
        cacheTime: 0,
    });
}
