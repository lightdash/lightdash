import {
    FeatureFlags,
    isApiError,
    WAREHOUSE_CONNECTION_NAME_CONFLICT_MESSAGE,
    type ApiCreateWarehouseConnectionRequest,
    type ApiError,
    type ApiUpdateWarehouseConnectionRequest,
    type ProjectWarehouseConnectionName,
    type WarehouseConnection,
    type WarehouseConnectionCapabilities,
    type WarehouseConnectionForUserCredentials,
    type WarehouseConnectionUserCredentials,
    type WarehouseConnectionWithCredentials,
} from '@lightdash/common';
import {
    useMutation,
    useQueries,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import useToaster from './toaster/useToaster';
import { useServerFeatureFlag } from './useServerOrClientFeatureFlag';

export type ProjectWarehouseConnections = {
    connections: WarehouseConnection[];
    capabilities: WarehouseConnectionCapabilities;
};

export type ProjectWarehouseConnectionsMode =
    | { mode: 'single' }
    | ({ mode: 'multiple' } & ProjectWarehouseConnections);

export type NameConflictHandler = (message: string) => void;

const isNameConflict = (error: ApiError['error']) =>
    error.name === 'ConflictError' &&
    error.message === WAREHOUSE_CONNECTION_NAME_CONFLICT_MESSAGE;

export const isSingleConnectionProject = (error: ApiError | null) =>
    error?.error.name === 'SingleConnectionProjectError';

export const hidesConnectionsPanel = (error: ApiError | null) =>
    error?.error.name === 'ForbiddenError';

const isSingleConnectionAnswer = (error: unknown) =>
    isApiError(error) &&
    error.error.statusCode === 409 &&
    isSingleConnectionProject(error);

const connectionsQueryKey = (projectUuid: string) => [
    'projects',
    projectUuid,
    'warehouse-connections',
];

const connectionQueryKey = (
    projectUuid: string,
    warehouseConnectionUuid: string,
) => [
    'projects',
    projectUuid,
    'warehouse-connections',
    warehouseConnectionUuid,
];

const connectionsUrl = (projectUuid: string) =>
    `/projects/${projectUuid}/warehouse-connections`;

export const useWarehouseConnections = (
    projectUuid: string,
    enabled = true,
) => {
    const lightdashApi = useLightdashApi();
    const { data: flag, isInitialLoading: isFlagLoading } =
        useServerFeatureFlag(FeatureFlags.MultiConnectionProjects);
    const isEnabled = enabled && flag?.enabled === true;
    const query = useQuery<ProjectWarehouseConnectionsMode, ApiError>({
        queryKey: connectionsQueryKey(projectUuid),
        queryFn: async () => {
            try {
                const listing = await lightdashApi<ProjectWarehouseConnections>(
                    {
                        url: connectionsUrl(projectUuid),
                        method: 'GET',
                        body: undefined,
                    },
                );
                return { mode: 'multiple', ...listing };
            } catch (error) {
                if (isSingleConnectionAnswer(error)) {
                    return { mode: 'single' };
                }
                throw error;
            }
        },
        enabled: isEnabled,
        retry: false,
    });
    return { ...query, isEnabled, isFlagLoading: enabled && isFlagLoading };
};

export const useWarehouseConnectionsForUserCredentials = (
    projectUuid: string,
    enabled = true,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<WarehouseConnectionForUserCredentials[], ApiError>({
        queryKey: [
            'projects',
            projectUuid,
            'warehouse-connection-user-credentials',
        ],
        queryFn: () =>
            lightdashApi<WarehouseConnectionForUserCredentials[]>({
                url: `/projects/${projectUuid}/warehouse-connection-user-credentials`,
                method: 'GET',
                body: undefined,
            }),
        enabled,
        retry: false,
    });
};

const userCredentialsQueryKey = (
    projectUuid: string,
    warehouseConnectionUuid: string,
) => [
    'projects',
    projectUuid,
    'warehouse-connections',
    warehouseConnectionUuid,
    'user-credentials',
];

export const useWarehouseConnectionsUserCredentials = (
    projectUuid: string,
    warehouseConnectionUuids: string[],
) => {
    const lightdashApi = useLightdashApi();
    return useQueries({
        queries: warehouseConnectionUuids.map((warehouseConnectionUuid) => ({
            queryKey: userCredentialsQueryKey(
                projectUuid,
                warehouseConnectionUuid,
            ),
            queryFn: () =>
                lightdashApi<WarehouseConnectionUserCredentials>({
                    url: `${connectionsUrl(projectUuid)}/${warehouseConnectionUuid}/user-credentials`,
                    method: 'GET',
                    body: undefined,
                }),
            retry: false,
        })),
    });
};

export const useWarehouseConnectionUserCredentialsMutation = (
    projectUuid: string,
    options: { onSuccess: () => void },
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<
        undefined,
        ApiError,
        {
            warehouseConnectionUuid: string;
            userWarehouseCredentialsUuid: string;
        }
    >(
        ({ warehouseConnectionUuid, userWarehouseCredentialsUuid }) =>
            lightdashApi<undefined>({
                url: `${connectionsUrl(projectUuid)}/${warehouseConnectionUuid}/user-credentials/${userWarehouseCredentialsUuid}`,
                method: 'PATCH',
                body: undefined,
            }),
        {
            mutationKey: [
                'update_warehouse_connection_user_credentials',
                projectUuid,
            ],
            onSuccess: async (_result, { warehouseConnectionUuid }) => {
                await queryClient.invalidateQueries(
                    userCredentialsQueryKey(
                        projectUuid,
                        warehouseConnectionUuid,
                    ),
                );
                showToastSuccess({
                    title: 'Credentials preference saved successfully',
                });
                options.onSuccess();
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: 'Failed to save credentials preference',
                    apiError: error,
                });
            },
        },
    );
};

export const useWarehouseConnection = (
    projectUuid: string,
    warehouseConnectionUuid: string | null,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<WarehouseConnectionWithCredentials, ApiError>({
        queryKey: connectionQueryKey(
            projectUuid,
            warehouseConnectionUuid ?? '',
        ),
        queryFn: () =>
            lightdashApi<WarehouseConnectionWithCredentials>({
                url: `${connectionsUrl(projectUuid)}/${warehouseConnectionUuid}`,
                method: 'GET',
                body: undefined,
            }),
        enabled: warehouseConnectionUuid !== null,
    });
};

const useConnectionInvalidation = (projectUuid: string) => {
    const queryClient = useQueryClient();
    return () =>
        queryClient.invalidateQueries(connectionsQueryKey(projectUuid));
};

export const useCreateWarehouseConnection = (
    projectUuid: string,
    options: {
        onSuccess: () => void;
        onNameConflict: NameConflictHandler;
    },
) => {
    const lightdashApi = useLightdashApi();
    const invalidate = useConnectionInvalidation(projectUuid);
    const { showToastSuccess } = useToaster();
    return useMutation<
        WarehouseConnection,
        ApiError,
        ApiCreateWarehouseConnectionRequest
    >(
        (data) =>
            lightdashApi<WarehouseConnection>({
                url: connectionsUrl(projectUuid),
                method: 'POST',
                body: JSON.stringify(data),
            }),
        {
            mutationKey: ['create_warehouse_connection', projectUuid],
            onSuccess: async () => {
                options.onSuccess();
                await invalidate();
                showToastSuccess({ title: 'Connection added' });
            },
            onError: ({ error }) => {
                if (isNameConflict(error)) {
                    options.onNameConflict(error.message);
                }
            },
        },
    );
};

export const useUpdateWarehouseConnection = (
    projectUuid: string,
    options: { onSuccess: () => void },
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const invalidate = useConnectionInvalidation(projectUuid);
    const { showToastSuccess } = useToaster();
    return useMutation<
        WarehouseConnection,
        ApiError,
        {
            warehouseConnectionUuid: string;
            data: ApiUpdateWarehouseConnectionRequest;
        }
    >(
        ({ warehouseConnectionUuid, data }) =>
            lightdashApi<WarehouseConnection>({
                url: `${connectionsUrl(projectUuid)}/${warehouseConnectionUuid}`,
                method: 'PATCH',
                body: JSON.stringify(data),
            }),
        {
            mutationKey: ['update_warehouse_connection', projectUuid],
            onSuccess: async (_connection, { warehouseConnectionUuid }) => {
                options.onSuccess();
                await Promise.all([
                    invalidate(),
                    queryClient.invalidateQueries(
                        connectionQueryKey(
                            projectUuid,
                            warehouseConnectionUuid,
                        ),
                    ),
                ]);
                showToastSuccess({ title: 'Connection saved' });
            },
        },
    );
};

export const useRenameWarehouseConnection = (
    projectUuid: string,
    options: {
        onSuccess: () => void;
        onNameConflict: NameConflictHandler;
        quietSuccess?: boolean;
    },
) => {
    const lightdashApi = useLightdashApi();
    const invalidate = useConnectionInvalidation(projectUuid);
    const { showToastSuccess } = useToaster();
    return useMutation<
        WarehouseConnection,
        ApiError,
        { warehouseConnectionUuid: string; name: string }
    >(
        ({ warehouseConnectionUuid, name }) =>
            lightdashApi<WarehouseConnection>({
                url: `${connectionsUrl(projectUuid)}/${warehouseConnectionUuid}/name`,
                method: 'PATCH',
                body: JSON.stringify({ name }),
            }),
        {
            mutationKey: ['rename_warehouse_connection', projectUuid],
            onSuccess: async () => {
                options.onSuccess();
                await invalidate();
                if (!options.quietSuccess) {
                    showToastSuccess({ title: 'Connection renamed' });
                }
            },
            onError: ({ error }) => {
                if (isNameConflict(error)) {
                    options.onNameConflict(error.message);
                }
            },
        },
    );
};

export const useRenameSingleWarehouseConnection = (projectUuid: string) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    return useMutation<ProjectWarehouseConnectionName, ApiError, string>(
        (name) =>
            lightdashApi<ProjectWarehouseConnectionName>({
                url: `/projects/${projectUuid}/warehouse-connection-name`,
                method: 'PATCH',
                body: JSON.stringify({ name }),
            }),
        {
            mutationKey: ['rename_single_warehouse_connection', projectUuid],
            onSuccess: () =>
                queryClient.invalidateQueries(['project', projectUuid]),
        },
    );
};

export const useDeleteWarehouseConnection = (
    projectUuid: string,
    options: { onSuccess: () => void },
) => {
    const lightdashApi = useLightdashApi();
    const invalidate = useConnectionInvalidation(projectUuid);
    const { showToastSuccess } = useToaster();
    return useMutation<undefined, ApiError, string>(
        (warehouseConnectionUuid) =>
            lightdashApi<undefined>({
                url: `${connectionsUrl(projectUuid)}/${warehouseConnectionUuid}`,
                method: 'DELETE',
                body: undefined,
            }),
        {
            mutationKey: ['delete_warehouse_connection', projectUuid],
            onSuccess: async () => {
                options.onSuccess();
                await invalidate();
                showToastSuccess({ title: 'Connection removed' });
            },
        },
    );
};
