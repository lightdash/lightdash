import { type ApiError } from '@lightdash/common';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import { invalidateLiveSources } from './invalidateLiveSources';

type DeleteParams = {
    projectUuid: string;
    connectionUuid: string;
};

const deleteLiveSource = async (
    lightdashApi: LightdashApi,
    { projectUuid, connectionUuid }: DeleteParams,
) =>
    lightdashApi<undefined>({
        url: `/ee/projects/${projectUuid}/live-sources/${connectionUuid}`,
        method: 'DELETE',
        body: undefined,
    });

type DeleteMessages = { deleted: string; failed: string };

export const useDeleteLiveSource = (messages: DeleteMessages) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<undefined, ApiError, DeleteParams>({
        mutationFn: (args: DeleteParams) =>
            deleteLiveSource(lightdashApi, args),
        onSuccess: async (_data, variables) => {
            await invalidateLiveSources(queryClient, variables.projectUuid);
            showToastSuccess({ title: messages.deleted });
        },
        onError: ({ error }) => {
            showToastApiError({
                title: messages.failed,
                apiError: error,
            });
        },
    });
};
