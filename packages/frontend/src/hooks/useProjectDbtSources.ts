import {
    type ApiCreateProjectDbtSource,
    type ApiError,
    type ApiUpdateProjectDbtSource,
    type ProjectCliDeployedExplores,
    type ProjectDbtSourceSummary,
    type ProjectDbtSourceWithConnection,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../api';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import useToaster from './toaster/useToaster';

const getProjectDbtSources = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
) =>
    lightdashApi<ProjectDbtSourceSummary[]>({
        url: `/projects/${projectUuid}/dbt-sources`,
        method: 'GET',
        body: undefined,
    });

const getProjectCliDeployedExplores = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
) =>
    lightdashApi<ProjectCliDeployedExplores | null>({
        url: `/projects/${projectUuid}/dbt-sources/cli-deployed-explores`,
        method: 'GET',
        body: undefined,
    });

const createProjectDbtSource = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    data: ApiCreateProjectDbtSource,
) =>
    lightdashApi<ProjectDbtSourceSummary>({
        url: `/projects/${projectUuid}/dbt-sources`,
        method: 'POST',
        body: JSON.stringify(data),
    });

const getProjectDbtSource = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    projectDbtSourceUuid: string,
) =>
    lightdashApi<ProjectDbtSourceWithConnection>({
        url: `/projects/${projectUuid}/dbt-sources/${projectDbtSourceUuid}`,
        method: 'GET',
        body: undefined,
    });

const updateProjectDbtSource = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    projectDbtSourceUuid: string,
    data: ApiUpdateProjectDbtSource,
) =>
    lightdashApi<ProjectDbtSourceSummary>({
        url: `/projects/${projectUuid}/dbt-sources/${projectDbtSourceUuid}`,
        method: 'PATCH',
        body: JSON.stringify(data),
    });

const deleteProjectDbtSource = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    projectDbtSourceUuid: string,
) =>
    lightdashApi<undefined>({
        url: `/projects/${projectUuid}/dbt-sources/${projectDbtSourceUuid}`,
        method: 'DELETE',
        body: undefined,
    });

export const useProjectDbtSources = (projectUuid?: string) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ProjectDbtSourceSummary[], ApiError>({
        queryKey: ['project_dbt_sources', projectUuid],
        queryFn: () => getProjectDbtSources(lightdashApi, projectUuid!),
        enabled: !!projectUuid,
    });
};

export const useProjectCliDeployedExplores = (
    projectUuid: string | undefined,
    enabled: boolean,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ProjectCliDeployedExplores | null, ApiError>({
        queryKey: ['project_dbt_sources', projectUuid, 'cli_deployed_explores'],
        queryFn: () =>
            getProjectCliDeployedExplores(lightdashApi, projectUuid!),
        enabled: enabled && !!projectUuid,
    });
};

export const useCreateProjectDbtSourceMutation = (
    projectUuid: string,
    options?: {
        onSuccess?: (source: ProjectDbtSourceSummary) => void;
        quietSuccess?: boolean;
    },
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess } = useToaster();
    return useMutation<
        ProjectDbtSourceSummary,
        ApiError,
        ApiCreateProjectDbtSource
    >((data) => createProjectDbtSource(lightdashApi, projectUuid, data), {
        mutationKey: ['create_project_dbt_source', projectUuid],
        onSuccess: async (source) => {
            options?.onSuccess?.(source);
            await queryClient.invalidateQueries([
                'project_dbt_sources',
                projectUuid,
            ]);
            if (!options?.quietSuccess) {
                showToastSuccess({ title: 'Source added' });
            }
        },
    });
};

export const useProjectDbtSource = (
    projectUuid: string,
    projectDbtSourceUuid?: string,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ProjectDbtSourceWithConnection, ApiError>({
        queryKey: ['project_dbt_source', projectUuid, projectDbtSourceUuid],
        queryFn: () =>
            getProjectDbtSource(
                lightdashApi,
                projectUuid,
                projectDbtSourceUuid!,
            ),
        enabled: !!projectDbtSourceUuid,
    });
};

export const useUpdateProjectDbtSourceMutation = (
    projectUuid: string,
    options?: { onSuccess?: (source: ProjectDbtSourceSummary) => void },
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess } = useToaster();
    return useMutation<
        ProjectDbtSourceSummary,
        ApiError,
        { projectDbtSourceUuid: string; data: ApiUpdateProjectDbtSource }
    >(
        ({ projectDbtSourceUuid, data }) =>
            updateProjectDbtSource(
                lightdashApi,
                projectUuid,
                projectDbtSourceUuid,
                data,
            ),
        {
            mutationKey: ['update_project_dbt_source', projectUuid],
            onSuccess: async (source, { projectDbtSourceUuid }) => {
                await Promise.all([
                    queryClient.invalidateQueries([
                        'project_dbt_sources',
                        projectUuid,
                    ]),
                    // The edit form reads the single-source query, so a stale
                    // entry would refill it with the pre-edit values.
                    queryClient.invalidateQueries([
                        'project_dbt_source',
                        projectUuid,
                        projectDbtSourceUuid,
                    ]),
                ]);
                options?.onSuccess?.(source);
                showToastSuccess({ title: 'Source saved' });
            },
        },
    );
};

export const useDeleteProjectDbtSourceMutation = (projectUuid: string) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess } = useToaster();
    return useMutation<undefined, ApiError, string>(
        (projectDbtSourceUuid) =>
            deleteProjectDbtSource(
                lightdashApi,
                projectUuid,
                projectDbtSourceUuid,
            ),
        {
            mutationKey: ['delete_project_dbt_source', projectUuid],
            onSuccess: async () => {
                await queryClient.invalidateQueries([
                    'project_dbt_sources',
                    projectUuid,
                ]);
                showToastSuccess({ title: 'Source removed' });
            },
        },
    );
};
