import { type ApiError, type LiveSourceListItem } from '@lightdash/common';
import { useQuery } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

const getLiveSources = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
) =>
    lightdashApi<LiveSourceListItem[]>({
        url: `/ee/projects/${projectUuid}/live-sources`,
        method: 'GET',
        body: undefined,
    });

/** The project's live sources, for those who manage them. */
export const useLiveSources = (projectUuid: string | undefined) => {
    const lightdashApi = useLightdashApi();
    return useQuery<LiveSourceListItem[], ApiError>({
        queryKey: ['live-sources', projectUuid],
        queryFn: () => getLiveSources(lightdashApi, projectUuid!),
        enabled: !!projectUuid,
        // Refetch when the tab regains focus so sources added in another tab show up on return.
        refetchOnWindowFocus: true,
    });
};
