import {
    type ApiError,
    type CreateLiveSource,
    type LiveSource,
} from '@lightdash/common';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import { invalidateLiveSources } from './invalidateLiveSources';

type CreateParams = {
    projectUuid: string;
    data: CreateLiveSource;
};

const createLiveSource = async (
    lightdashApi: LightdashApi,
    { projectUuid, data }: CreateParams,
) =>
    lightdashApi<LiveSource>({
        url: `/ee/projects/${projectUuid}/live-sources`,
        method: 'POST',
        body: JSON.stringify(data),
    });

export const useCreateLiveSource = () => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<LiveSource, ApiError, CreateParams>({
        mutationFn: (args: CreateParams) =>
            createLiveSource(lightdashApi, args),
        onSuccess: async (_source, variables) => {
            await invalidateLiveSources(queryClient, variables.projectUuid);
            showToastSuccess({ title: 'Live source added' });
        },
        onError: ({ error }) => {
            showToastApiError({
                title: "Couldn't add the live source",
                apiError: error,
            });
        },
    });
};
