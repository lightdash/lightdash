import { type ApiError } from '@lightdash/common';
import { useMutation } from '@tanstack/react-query';
import { type LightdashApi } from '../../api';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import useToaster from '../toaster/useToaster';

const signOutEverywhereQuery = async (lightdashApi: LightdashApi) =>
    lightdashApi<null>({
        url: `/user/me/sign-out-everywhere`,
        method: 'POST',
        body: undefined,
    });

export const useSignOutEverywhereMutation = () => {
    const lightdashApi = useLightdashApi();
    const { showToastApiError } = useToaster();
    return useMutation<null, ApiError>(
        () => signOutEverywhereQuery(lightdashApi),
        {
            mutationKey: ['sign_out_everywhere'],
            onSuccess: () => {
                window.location.href = '/login';
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: 'Failed to sign out everywhere',
                    apiError: error,
                });
            },
        },
    );
};
