import {
    WarehouseTypes,
    type ApiError,
    type ApiSuccessEmpty,
    type HealthState,
    type Project,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { type LightdashApi } from '../api';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import useHealth from './health/useHealth';
import useToaster from './toaster/useToaster';
import { useProject } from './useProject';

const triggerDatabricksLogin = async (
    siteUrl: string,
    options?: {
        projectUuid?: string;
        projectName?: string;
        serverHostName?: string;
        credentialsName?: string;
        userOauthClientId?: string;
    },
) => {
    return new Promise<void>((resolve, reject) => {
        const channel = new BroadcastChannel('lightdash-oauth-popup');
        const params = new URLSearchParams({ isPopup: 'true' });
        if (options?.projectUuid) {
            params.set('projectUuid', options.projectUuid);
        } else if (options?.serverHostName) {
            params.set('serverHostName', options.serverHostName);
        }
        if (options?.projectName) {
            params.set('projectName', options.projectName);
        }
        if (options?.credentialsName) {
            params.set('credentialsName', options.credentialsName);
        }
        if (options?.userOauthClientId) {
            params.set('userOauthClientId', options.userOauthClientId);
        }
        const loginUrl = `${siteUrl}/api/v1/login/databricks?${params.toString()}`;
        console.info(`Opening popup with url: ${loginUrl}`);

        const popupWindow = window.open(
            loginUrl,
            'login-popup',
            'width=600,height=600',
        );

        if (!popupWindow) {
            reject(new Error('Failed to open popup window'));
            return;
        }

        const handleMessage = (event: MessageEvent) => {
            if (event.origin !== siteUrl) return;

            if (event.data === 'success') {
                resolve();
            } else {
                reject(new Error('Authentication failed'));
            }

            channel.removeEventListener('message', handleMessage);
            channel.close();
            popupWindow.close();
        };

        channel.addEventListener('message', handleMessage);
    });
};

const getSavedUserOauthClientId = (
    project: Project | undefined,
): string | undefined =>
    project?.warehouseConnection?.type === WarehouseTypes.DATABRICKS
        ? project.warehouseConnection.userOauthClientId
        : undefined;

/**
 * "Sign in with Databricks" needs an OAuth client: the instance's, or one set
 * on the project. `userOauthClientId` is the project form's unsaved value and
 * takes the place of the saved one.
 */
export const isDatabricksSsoAvailable = (
    health: HealthState | undefined,
    userOauthClientId: string | undefined,
): boolean => {
    const databricks = health?.auth.databricks;
    return (
        !!databricks?.enabled ||
        (!!databricks?.allowProjectOauthClient && !!userOauthClientId?.trim())
    );
};

export const useIsDatabricksSsoEnabled = (projectUuid?: string) => {
    const health = useHealth();
    const { data: project } = useProject(projectUuid);
    return isDatabricksSsoAvailable(
        health.data,
        getSavedUserOauthClientId(project),
    );
};

export function useDatabricksLoginPopup({
    onLogin: _onLogin,
    projectUuid,
    projectName,
    serverHostName,
    credentialsName,
    userOauthClientId,
}: {
    onLogin: () => Promise<void>;
    projectUuid?: string;
    projectName?: string;
    serverHostName?: string;
    credentialsName?: string;
    userOauthClientId?: string;
}) {
    const { showToastError } = useToaster();
    const health = useHealth();
    const queryClient = useQueryClient();
    const { data: project } = useProject(projectUuid);
    const clientId =
        userOauthClientId === undefined
            ? getSavedUserOauthClientId(project)
            : userOauthClientId;
    const isSsoEnabled = isDatabricksSsoAvailable(health.data, clientId);
    const requestedClientId = userOauthClientId?.trim() || undefined;
    const ssoMutation = useMutation({
        mutationFn: () =>
            triggerDatabricksLogin(health.data?.siteUrl || '', {
                projectUuid,
                projectName,
                serverHostName,
                credentialsName,
                userOauthClientId: requestedClientId,
            }),
        onSuccess: async () => {
            // Invalidate user warehouse credentials since the backend creates
            // credentials during the OAuth flow
            await queryClient.invalidateQueries(['user_warehouse_credentials']);
            await _onLogin?.();
        },
        onError: (error: Error) => {
            showToastError({
                title: 'Authentication failed',
                subtitle: error.message || 'Please try again',
            });
        },
    });

    return useMemo(() => {
        return {
            ...ssoMutation,
            isSsoEnabled,
        };
    }, [ssoMutation, isSsoEnabled]);
}

const getIsAuthenticatedForProject = async (
    lightdashApi: LightdashApi,
    projectUuid?: string,
    serverHostName?: string,
) =>
    lightdashApi<ApiSuccessEmpty['results']>({
        url: `/databricks/sso/is-authenticated${
            projectUuid
                ? `?projectUuid=${encodeURIComponent(projectUuid)}`
                : serverHostName
                  ? `?serverHostName=${encodeURIComponent(serverHostName)}`
                  : ''
        }`,
        method: 'GET',
        body: undefined,
    });

export const useIsDatabricksAuthenticated = ({
    projectUuid,
    serverHostName,
}: {
    projectUuid?: string;
    serverHostName?: string;
}) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ApiSuccessEmpty['results'], ApiError>({
        queryKey: [
            'databricks-sso-is-authenticated',
            projectUuid,
            serverHostName,
        ],
        queryFn: () =>
            getIsAuthenticatedForProject(
                lightdashApi,
                projectUuid,
                serverHostName,
            ),
        enabled: !!projectUuid || !!serverHostName,
    });
};
