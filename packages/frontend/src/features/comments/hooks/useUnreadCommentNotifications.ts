import { NotificationResourceType } from '@lightdash/common';
import { useCallback, useMemo } from 'react';
import {
    useGetNotifications,
    useUpdateNotification,
} from '../../notifications/hooks/useNotifications';

/** The user's unread notifications about a dashboard's tiles, or about one tile. */
export const useUnreadCommentNotifications = ({
    dashboardUuid,
    dashboardTileUuid,
    enabled,
}: {
    dashboardUuid: string | undefined;
    dashboardTileUuid: string | null;
    enabled: boolean;
}) => {
    const { data: inAppNotifications } = useGetNotifications(
        NotificationResourceType.InApp,
        enabled,
    );
    // Comment notifications had their own type before they became in-app ones
    const { data: olderNotifications } = useGetNotifications(
        NotificationResourceType.DashboardComments,
        enabled,
    );
    const { mutate: updateNotification } = useUpdateNotification();

    const unreadNotifications = useMemo(
        () =>
            [
                ...(inAppNotifications ?? []).map((notification) => ({
                    notification,
                    tile: notification.metadata.subject,
                })),
                ...(olderNotifications ?? []).map((notification) => ({
                    notification,
                    tile: notification.metadata,
                })),
            ]
                .filter(
                    ({ notification, tile }) =>
                        !notification.viewed &&
                        !!tile &&
                        tile.dashboardUuid === dashboardUuid &&
                        (dashboardTileUuid === null ||
                            tile.dashboardTileUuid === dashboardTileUuid),
                )
                .map(({ notification }) => notification),
        [
            inAppNotifications,
            olderNotifications,
            dashboardUuid,
            dashboardTileUuid,
        ],
    );

    const markAllAsViewed = useCallback(() => {
        unreadNotifications.forEach(({ notificationId, resourceType }) =>
            updateNotification({
                notificationId,
                resourceType,
                toUpdate: { viewed: true },
            }),
        );
    }, [unreadNotifications, updateNotification]);

    return { unreadCount: unreadNotifications.length, markAllAsViewed };
};
