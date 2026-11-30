import {
    type ApiError,
    type ApiGetNotifications,
    ApiNotificationResourceType,
    type ApiNotificationUpdateParams,
    type ApiSuccessEmpty,
    type Notification,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { chunk } from 'es-toolkit/compat';
import { type LightdashApi } from '../../../api';
import useApp from '../../../providers/App/useApp';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

type NotificationForResource<T extends ApiNotificationResourceType> = Extract<
    Notification,
    { resourceType: T }
>;

const getNotifications = async <T extends ApiNotificationResourceType>(
    lightdashApi: LightdashApi,
    type: T,
): Promise<NotificationForResource<T>[]> => {
    const results = await lightdashApi<ApiGetNotifications['results']>({
        url: `/notifications?type=${type}`,
        method: 'GET',
        body: undefined,
    });

    return results as NotificationForResource<T>[];
};

export const useGetNotifications = <T extends ApiNotificationResourceType>(
    type: T,
    enabled: boolean,
) => {
    const lightdashApi = useLightdashApi();
    const { user } = useApp();
    return useQuery<NotificationForResource<T>[], ApiError>(
        [
            'notifications',
            type,
            user.data?.userUuid,
            user.data?.organizationUuid,
        ],
        () => getNotifications(lightdashApi, type),
        {
            refetchInterval: 3 * 60 * 1000, // 3 minutes
            retry: (failures, error) =>
                type === ApiNotificationResourceType.InApp
                    ? failures < 3 && error.error.statusCode >= 500
                    : error.error.statusCode !== 403,
            enabled,
        },
    );
};

const updateNotification = (
    lightdashApi: LightdashApi,
    notificationId: string,
    toUpdate: ApiNotificationUpdateParams,
) =>
    lightdashApi<ApiSuccessEmpty>({
        url: `/notifications/${notificationId}`,
        method: 'PATCH',
        body: JSON.stringify(toUpdate),
    });

export const useUpdateNotification = () => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();

    return useMutation<
        ApiSuccessEmpty,
        ApiError,
        { toUpdate: ApiNotificationUpdateParams } & Pick<
            Notification,
            'notificationId' | 'resourceType'
        >
    >(
        ({ notificationId, toUpdate }) =>
            updateNotification(lightdashApi, notificationId, toUpdate),
        {
            mutationKey: ['update-notification'],
            onSuccess: async (_, { resourceType }) => {
                await queryClient.invalidateQueries([
                    'notifications',
                    resourceType,
                ]);

                // TODO: Invalidate dashboard comments query if after viewing a dashboard comment notification and on the current dashboard
            },
        },
    );
};

export const useMarkAllNotificationsRead = () => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { user } = useApp();

    return useMutation({
        mutationKey: ['mark-all-notifications-read'],
        mutationFn: async (notifications: readonly Notification[]) => {
            const unread = notifications.filter(
                (notification) => !notification.viewed,
            );
            if (unread.length === 0) return;

            let hasFailures = false;
            // Each PATCH updates one item. Limit concurrency while still trying the remaining items on failure.
            for (const batch of chunk(unread, 5)) {
                // eslint-disable-next-line no-await-in-loop
                const results = await Promise.allSettled(
                    batch.map(({ notificationId }) =>
                        updateNotification(lightdashApi, notificationId, {
                            viewed: true,
                        }),
                    ),
                );
                if (results.some((result) => result.status === 'rejected')) {
                    hasFailures = true;
                }
            }
            await queryClient.invalidateQueries({
                queryKey: ['notifications'],
                predicate: ({
                    queryKey: [, type, userUuid, organizationUuid],
                }) =>
                    userUuid === user.data?.userUuid &&
                    organizationUuid === user.data?.organizationUuid &&
                    unread.some(({ resourceType }) => resourceType === type),
            });
            if (hasFailures) {
                throw new Error(
                    'Some notifications could not be marked as read.',
                );
            }
        },
    });
};
