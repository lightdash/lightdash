import {
    type ApiCreateOrganizationRequest,
    type ApiError,
    type CreateOrganization,
} from '@lightdash/common';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../../api';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import { getRecaptchaToken } from '../../utils/recaptcha';
import { refetchFeatureFlags } from '../useServerOrClientFeatureFlag';

const createOrgQuery = async (
    lightdashApi: LightdashApi,
    data: ApiCreateOrganizationRequest,
) =>
    lightdashApi<null>({
        url: `/org`,
        method: 'PUT',
        body: JSON.stringify(data),
    });

export const useOrganizationCreateMutation = (recaptchaSiteKey?: string) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    return useMutation<null, ApiError, CreateOrganization>(
        async (data) =>
            createOrgQuery(lightdashApi, {
                ...data,
                recaptchaToken: recaptchaSiteKey
                    ? await getRecaptchaToken(
                          recaptchaSiteKey,
                          'organization_create',
                      )
                    : undefined,
            }),
        {
            mutationKey: ['organization_create'],
            onSuccess: async () => {
                await Promise.all([
                    queryClient.invalidateQueries(['user']),
                    queryClient.invalidateQueries(['organization']),
                    refetchFeatureFlags(queryClient),
                ]);
            },
        },
    );
};
