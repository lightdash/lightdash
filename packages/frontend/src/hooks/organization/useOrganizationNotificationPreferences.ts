import {
    type ApiError,
    type NotificationPreference,
    type OrganizationNotificationPreference,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import useToaster from '../toaster/useToaster';

const PREFERENCES_URL = '/org/notification-preferences';
const QUERY_KEY = ['organization_notification_preferences'];

export const useOrganizationNotificationPreferences = () => {
    const lightdashApi = useLightdashApi();
    return useQuery<OrganizationNotificationPreference[], ApiError>({
        queryKey: QUERY_KEY,
        queryFn: () =>
            lightdashApi<OrganizationNotificationPreference[]>({
                url: PREFERENCES_URL,
                method: 'GET',
                body: undefined,
            }),
    });
};

export const useUpdateOrganizationNotificationPreference = (
    organizationName: string,
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<
        OrganizationNotificationPreference[],
        ApiError,
        NotificationPreference
    >({
        mutationFn: (preference) =>
            lightdashApi<OrganizationNotificationPreference[]>({
                url: PREFERENCES_URL,
                method: 'PATCH',
                body: JSON.stringify(preference),
            }),
        // A load that started before the save would bring the old value back.
        onMutate: () => queryClient.cancelQueries(QUERY_KEY),
        onSuccess: (preferences) => {
            queryClient.setQueryData(QUERY_KEY, preferences);
            showToastSuccess({
                title: `Saved for everyone in ${organizationName}`,
            });
        },
        onError: ({ error }) => {
            showToastApiError({
                title: "Couldn't save your change",
                apiError: error,
            });
        },
    });
};
