import {
    type ApiError,
    type OrganizationPersonalAccessTokenStatus,
} from '@lightdash/common';
import { useQuery } from '@tanstack/react-query';
import { type LightdashApi } from '../../api';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';

export const ORGANIZATION_PERSONAL_ACCESS_TOKEN_STATUS_QUERY_KEY = [
    'organization_personal_access_token_status',
];

const getStatus = async (lightdashApi: LightdashApi) =>
    lightdashApi<OrganizationPersonalAccessTokenStatus>({
        url: '/org/settings/personal-access-tokens',
        method: 'GET',
        body: undefined,
    });

export const useOrganizationPersonalAccessTokenStatus = ({
    enabled = true,
}: { enabled?: boolean } = {}) => {
    const lightdashApi = useLightdashApi();
    return useQuery<OrganizationPersonalAccessTokenStatus, ApiError>({
        queryKey: ORGANIZATION_PERSONAL_ACCESS_TOKEN_STATUS_QUERY_KEY,
        queryFn: () => getStatus(lightdashApi),
        enabled,
    });
};
