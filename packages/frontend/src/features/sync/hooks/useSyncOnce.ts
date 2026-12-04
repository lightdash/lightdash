import {
    getErrorMessage,
    isApiError,
    type SendNowScheduler,
} from '@lightdash/common';
import { useMutation } from '@tanstack/react-query';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import {
    pollJobStatus,
    sendNowScheduler,
} from '../../scheduler/hooks/useScheduler';

export const useSyncOnce = () => {
    const api = useLightdashApi();
    const { showToastSuccess, showToastError } = useToaster();
    return useMutation({
        mutationFn: async (scheduler: SendNowScheduler) => {
            const { jobId } = await sendNowScheduler(api, scheduler);
            await pollJobStatus(api, jobId);
        },
        onSuccess: () => showToastSuccess({ title: 'Spreadsheet synced' }),
        onError: (error: unknown) =>
            showToastError({
                title: 'Could not complete the sync',
                subtitle: isApiError(error)
                    ? error.error.message
                    : getErrorMessage(error),
            }),
    });
};
