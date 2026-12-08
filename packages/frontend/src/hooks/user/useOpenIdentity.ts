import {
    isOpenIdIdentityIssuerType,
    type ApiError,
    type DeleteOpenIdentity,
    type LoginOptions,
    type OpenIdIdentityIssuerType,
    type OpenIdIdentitySummary,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../../api';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import useToaster from '../toaster/useToaster';

const deleteOpenIdentity = async (
    lightdashApi: LightdashApi,
    data: DeleteOpenIdentity,
) =>
    lightdashApi<null>({
        url: `/user/identity`,
        method: 'DELETE',
        body: JSON.stringify(data),
    });

export const useDeleteOpenIdentityMutation = () => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<null, ApiError, DeleteOpenIdentity>(
        (data: DeleteOpenIdentity) => deleteOpenIdentity(lightdashApi, data),
        {
            onSuccess: async () => {
                await queryClient.invalidateQueries(['user_identities']);
                showToastSuccess({
                    title: `Deleted! Social login was deleted.`,
                });
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: `Failed to delete social login`,
                    apiError: error,
                });
            },
        },
    );
};

const createOpenIdLinkIntent = async (
    lightdashApi: LightdashApi,
    issuerType: OpenIdIdentitySummary['issuerType'],
) =>
    lightdashApi<undefined>({
        url: `/user/identities/link-intent`,
        method: 'POST',
        body: JSON.stringify({ issuerType }),
    });

export const useCreateOpenIdLinkIntentMutation = () => {
    const lightdashApi = useLightdashApi();
    const { showToastApiError } = useToaster();
    return useMutation<
        undefined,
        ApiError,
        OpenIdIdentitySummary['issuerType']
    >((issuerType) => createOpenIdLinkIntent(lightdashApi, issuerType), {
        onError: ({ error }) => {
            showToastApiError({
                title: `Failed to add sign-in method`,
                apiError: error,
            });
        },
    });
};

const getLoginOptionsForEmail = async (
    lightdashApi: LightdashApi,
    email: string,
) =>
    lightdashApi<LoginOptions>({
        url: `/user/login-options?${new URLSearchParams({ email }).toString()}`,
        method: 'GET',
        body: undefined,
    });

export const useSsoProvidersForEmail = (email: string | undefined) => {
    const lightdashApi = useLightdashApi();
    return useQuery<LoginOptions, ApiError, Set<OpenIdIdentityIssuerType>>({
        queryKey: ['ssoProvidersForEmail', email],
        queryFn: () => getLoginOptionsForEmail(lightdashApi, email ?? ''),
        enabled: !!email,
        select: (options) =>
            new Set(options.showOptions.filter(isOpenIdIdentityIssuerType)),
    });
};

const getIdentitiesQuery = async (lightdashApi: LightdashApi) =>
    lightdashApi<
        Record<OpenIdIdentitySummary['issuerType'], OpenIdIdentitySummary[]>
    >({
        url: '/user/identities',
        method: 'GET',
        body: undefined,
    });

export const useOpenIdentities = () => {
    const lightdashApi = useLightdashApi();
    return useQuery<
        Record<OpenIdIdentitySummary['issuerType'], OpenIdIdentitySummary[]>,
        ApiError
    >({
        queryKey: ['user_identities'],
        queryFn: () => getIdentitiesQuery(lightdashApi),
    });
};
