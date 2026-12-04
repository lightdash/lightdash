import {
    type ApiError,
    type CreateSchedulerAndTargetsWithoutIds,
    type SchedulerAndTargets,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

const getSqlChartSchedulers = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    savedSqlUuid: string,
) =>
    lightdashApi<SchedulerAndTargets[]>({
        url: `/projects/${projectUuid}/sqlRunner/saved/${savedSqlUuid}/schedulers?includeLatestRun=true`,
        method: 'GET',
        body: undefined,
    });

export const useSqlChartSchedulers = (
    projectUuid: string,
    savedSqlUuid: string,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<SchedulerAndTargets[], ApiError>({
        queryKey: ['sql_chart_schedulers', savedSqlUuid],
        queryFn: () =>
            getSqlChartSchedulers(lightdashApi, projectUuid, savedSqlUuid),
        enabled: !!savedSqlUuid && !!projectUuid,
    });
};

const createSqlChartScheduler = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    savedSqlUuid: string,
    data: CreateSchedulerAndTargetsWithoutIds,
) =>
    lightdashApi<SchedulerAndTargets>({
        url: `/projects/${projectUuid}/sqlRunner/saved/${savedSqlUuid}/schedulers`,
        method: 'POST',
        body: JSON.stringify(data),
    });

export const useSqlChartSchedulerCreateMutation = (
    projectUuid: string | undefined,
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<
        SchedulerAndTargets,
        ApiError,
        { resourceUuid: string; data: CreateSchedulerAndTargetsWithoutIds }
    >(
        ({ resourceUuid, data }) => {
            if (!projectUuid) {
                throw new Error('projectUuid is required');
            }
            return createSqlChartScheduler(
                lightdashApi,
                projectUuid,
                resourceUuid,
                data,
            );
        },
        {
            mutationKey: ['create_sql_chart_scheduler'],
            onSuccess: async (_, variables) => {
                await queryClient.invalidateQueries([
                    'sql_chart_schedulers',
                    variables.resourceUuid,
                ]);
                showToastSuccess({
                    title: `Success! Scheduled delivery was created.`,
                });
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: `Failed to create scheduled delivery`,
                    apiError: error,
                });
            },
        },
    );
};
