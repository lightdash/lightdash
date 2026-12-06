import { type ApiError, type ApiLiveSqlTables } from '@lightdash/common';
import { useQuery } from '@tanstack/react-query';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

/** The live tables the user may read in SQL as `live.<table>`, with their columns. */
export const useLiveSqlTables = (projectUuid: string | undefined) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ApiLiveSqlTables['results'], ApiError>({
        queryKey: ['sqlRunner', 'liveTables', projectUuid],
        queryFn: () =>
            lightdashApi<ApiLiveSqlTables['results']>({
                url: `/projects/${projectUuid}/sqlRunner/liveTables`,
                method: 'GET',
                body: undefined,
            }),
        retry: false,
        enabled: !!projectUuid,
    });
};
