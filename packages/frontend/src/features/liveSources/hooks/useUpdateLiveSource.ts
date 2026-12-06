import {
    type ApiError,
    type LiveSource,
    type UpdateLiveSource,
} from '@lightdash/common';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import { invalidateLiveSources } from './invalidateLiveSources';

type UpdateParams = {
    projectUuid: string;
    connectionUuid: string;
    data: UpdateLiveSource;
};

const updateLiveSource = async (
    lightdashApi: LightdashApi,
    { projectUuid, connectionUuid, data }: UpdateParams,
) =>
    lightdashApi<LiveSource>({
        url: `/ee/projects/${projectUuid}/live-sources/${connectionUuid}`,
        method: 'PATCH',
        body: JSON.stringify(data),
    });

export const useUpdateLiveSource = () => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<LiveSource, ApiError, UpdateParams>({
        mutationFn: (args: UpdateParams) =>
            updateLiveSource(lightdashApi, args),
        onSuccess: async (_source, variables) => {
            await invalidateLiveSources(queryClient, variables.projectUuid);
            showToastSuccess({ title: 'Live source updated' });
        },
        onError: ({ error }) => {
            showToastApiError({
                title: 'Failed to update live source',
                apiError: error,
            });
        },
    });
};
