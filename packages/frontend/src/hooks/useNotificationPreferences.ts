import {
    type ApiError,
    type NotificationPreference,
    type OrganizationNotificationPreference,
    type UserNotificationPreference,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import useToaster from './toaster/useToaster';

type PreferenceByUrl = {
    '/org/notification-preferences': OrganizationNotificationPreference;
    '/user/me/notification-preferences': UserNotificationPreference;
};

export type NotificationPreferencesUrl = keyof PreferenceByUrl;

export type SavedNotificationPreference<
    Url extends NotificationPreferencesUrl,
> = PreferenceByUrl[Url];

const QUERY_KEY = ['notification_preferences'];

export const useNotificationPreferences = <
    Url extends NotificationPreferencesUrl,
>(
    url: Url,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<SavedNotificationPreference<Url>[], ApiError>({
        queryKey: [...QUERY_KEY, url],
        queryFn: () =>
            lightdashApi<SavedNotificationPreference<Url>[]>({
                url,
                method: 'GET',
                body: undefined,
            }),
    });
};

export const useUpdateNotificationPreference = <
    Url extends NotificationPreferencesUrl,
>(
    url: Url,
    savedMessage: string,
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<
        SavedNotificationPreference<Url>[],
        ApiError,
        NotificationPreference
    >({
        mutationFn: (preference) =>
            lightdashApi<SavedNotificationPreference<Url>[]>({
                url,
                method: 'PATCH',
                body: JSON.stringify(preference),
            }),
        // A load that started before the save would bring the old value back.
        onMutate: () => queryClient.cancelQueries(QUERY_KEY),
        onSuccess: async (preferences) => {
            // The organization's choice also changes what people see for themselves.
            await queryClient.invalidateQueries({
                queryKey: QUERY_KEY,
                refetchType: 'none',
            });
            queryClient.setQueryData([...QUERY_KEY, url], preferences);
            showToastSuccess({ title: savedMessage });
        },
        onError: ({ error }) => {
            showToastApiError({
                title: "Couldn't save your change",
                apiError: error,
            });
            // An admin may have turned it off for everyone in the meantime.
            void queryClient.invalidateQueries(QUERY_KEY);
        },
    });
};
