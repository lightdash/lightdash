import { type ApiError } from '@lightdash/common';
import { useMutation } from '@tanstack/react-query';
import { type LightdashApi } from '../api';
import useApp from '../providers/App/useApp';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import useToaster from './toaster/useToaster';

const signOutOrganizationMember = async (
    lightdashApi: LightdashApi,
    userUuid: string,
) =>
    lightdashApi<null>({
        url: `/org/users/${userUuid}/sign-out`,
        method: 'POST',
        body: undefined,
    });

const signOutAllOrganizationMembers = async (lightdashApi: LightdashApi) =>
    lightdashApi<null>({
        url: `/org/users/sign-out`,
        method: 'POST',
        body: undefined,
    });

export const useSignOutOrganizationMemberMutation = () => {
    const lightdashApi = useLightdashApi();
    const { user } = useApp();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<null, ApiError, string>(
        (userUuid) => signOutOrganizationMember(lightdashApi, userUuid),
        {
            mutationKey: ['organization_member_sign_out'],
            onSuccess: (_data, userUuid) => {
                // Signing yourself out ends this session too
                if (userUuid === user.data?.userUuid) {
                    window.location.href = '/login';
                    return;
                }
                showToastSuccess({ title: 'User signed out everywhere' });
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: 'Failed to sign out user',
                    apiError: error,
                });
            },
        },
    );
};

export const useSignOutAllOrganizationMembersMutation = () => {
    const lightdashApi = useLightdashApi();
    const { showToastApiError } = useToaster();
    return useMutation<null, ApiError>(
        () => signOutAllOrganizationMembers(lightdashApi),
        {
            mutationKey: ['organization_members_sign_out_all'],
            onSuccess: () => {
                window.location.href = '/login';
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: 'Failed to sign out all users',
                    apiError: error,
                });
            },
        },
    );
};
