import { type NotificationDashboardComment } from '@lightdash/common';
import { Menu } from '@mantine/core';
import { IconMessageCircle } from '@tabler/icons-react';
import { useCallback, type FC } from 'react';
import { useNavigate } from 'react-router';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import { useUpdateNotification } from '../hooks/useNotifications';
import { NotificationRowContent } from './NotificationRowContent';

type Props = {
    projectUuid: string;
    notifications: NotificationDashboardComment[];
};

function getCommentTitle({
    message,
    metadata,
}: NotificationDashboardComment): string {
    if (!message || !metadata) return message ?? 'Dashboard comment';
    const { dashboardName, dashboardTileName } = metadata;
    const suffix = ` in dashboard "${dashboardName}"${dashboardTileName ? ` in tile "${dashboardTileName}"` : ''}`;
    const text = message.trimEnd();
    if (!text.endsWith(suffix)) return text;
    const action = text.slice(0, -suffix.length);
    return dashboardTileName ? `${action} in ${dashboardTileName}` : action;
}

export const DashboardCommentsNotifications: FC<Props> = ({
    projectUuid,
    notifications,
}) => {
    const { track } = useTracking();
    const navigate = useNavigate();
    const { mutateAsync: updateNotification } = useUpdateNotification();

    const handleOnNotificationClick = useCallback(
        async (notification: NotificationDashboardComment) => {
            await updateNotification({
                notificationId: notification.notificationId,
                resourceType: notification.resourceType,
                toUpdate: {
                    viewed: true,
                },
            });

            track({
                name: EventName.NOTIFICATIONS_COMMENTS_ITEM_CLICKED,
                properties: {
                    hasMention: true, // TODO: At the moment, comments' notifications are always mentions
                    dashboardUuid: notification.metadata?.dashboardUuid,
                    dashboardTileUuid: notification.metadata?.dashboardTileUuid,
                },
            });

            void navigate(
                `/projects/${projectUuid}${notification.url}${
                    notification.metadata?.dashboardTileUuid
                        ? `?tileUuid=${notification.metadata?.dashboardTileUuid}`
                        : ''
                }`,
            );
        },
        [navigate, projectUuid, track, updateNotification],
    );

    return (
        <>
            {notifications.map((notification) => (
                <Menu.Item
                    p={0}
                    key={notification.notificationId}
                    onClick={() => handleOnNotificationClick(notification)}
                >
                    <NotificationRowContent
                        icon={IconMessageCircle}
                        color="blue"
                        title={getCommentTitle(notification)}
                        description={notification.metadata?.dashboardName}
                        viewed={notification.viewed}
                        createdAt={notification.createdAt}
                    />
                </Menu.Item>
            ))}
        </>
    );
};
