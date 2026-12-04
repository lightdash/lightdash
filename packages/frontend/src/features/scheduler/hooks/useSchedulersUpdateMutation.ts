import {
    type ApiError,
    type SchedulerAndTargets,
    type UpdateSchedulerAndTargetsWithoutId,
} from '@lightdash/common';
import {
    useMutation,
    useQueryClient,
    type QueryClient,
} from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

const updateScheduler = async (
    lightdashApi: LightdashApi,
    uuid: string,
    data: UpdateSchedulerAndTargetsWithoutId,
) =>
    lightdashApi<SchedulerAndTargets>({
        url: `/schedulers/${uuid}`,
        method: 'PATCH',
        body: JSON.stringify(data),
    });

export const useSchedulersUpdateMutation = (schedulerUuid: string) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<
        SchedulerAndTargets,
        ApiError,
        UpdateSchedulerAndTargetsWithoutId
    >((data) => updateScheduler(lightdashApi, schedulerUuid, data), {
        mutationKey: ['update_scheduler'],
        onSuccess: async () => {
            await queryClient.invalidateQueries(['chart_schedulers']);
            await queryClient.invalidateQueries(['dashboard_schedulers']);
            await queryClient.invalidateQueries(['sql_chart_schedulers']);
            await queryClient.invalidateQueries(['app_schedulers']);
            await queryClient.invalidateQueries(['scheduler', schedulerUuid]);
            showToastSuccess({
                title: `Success! Scheduled delivery was updated.`,
            });
        },
        onError: ({ error }) => {
            showToastApiError({
                title: `Failed to update scheduled delivery`,
                apiError: error,
            });
        },
    });
};

const updateSchedulerEnabled = async (
    lightdashApi: LightdashApi,
    uuid: string,
    enabled: boolean,
) =>
    lightdashApi<SchedulerAndTargets>({
        url: `/schedulers/${uuid}/enabled`,
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
    });

export const invalidateSchedulerState = (
    queryClient: QueryClient,
    schedulerUuid: string,
) =>
    Promise.all([
        queryClient.invalidateQueries(['chart_schedulers']),
        queryClient.invalidateQueries(['dashboard_schedulers']),
        queryClient.invalidateQueries(['sql_chart_schedulers']),
        queryClient.invalidateQueries(['app_schedulers']),
        queryClient.invalidateQueries(['scheduler', schedulerUuid]),
        queryClient.invalidateQueries(['paginatedSchedulers']),
    ]);

export const useSchedulersEnabledUpdateMutation = (schedulerUuid: string) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastApiError } = useToaster();
    return useMutation<SchedulerAndTargets, ApiError, boolean>(
        (enabled) =>
            updateSchedulerEnabled(lightdashApi, schedulerUuid, enabled),
        {
            mutationKey: ['update_scheduler_enabled'],
            onSuccess: async () => {
                await invalidateSchedulerState(queryClient, schedulerUuid);
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: `Failed to update scheduled delivery`,
                    apiError: error,
                });
            },
        },
    );
};
