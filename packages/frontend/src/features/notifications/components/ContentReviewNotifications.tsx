import { type NotificationContentReview } from '@lightdash/common';
import { Menu } from '@mantine/core';
import { IconClipboardCheck } from '@tabler/icons-react';
import { useCallback, type FC } from 'react';
import { useNavigate } from 'react-router';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import { useUpdateNotification } from '../hooks/useNotifications';
import { NotificationRowContent } from './NotificationRowContent';

type Props = {
    notifications: NotificationContentReview[];
};

export const ContentReviewNotifications: FC<Props> = ({ notifications }) => {
    const { track } = useTracking();
    const navigate = useNavigate();
    const { mutateAsync: updateNotification } = useUpdateNotification();

    const handleOnNotificationClick = useCallback(
        async (notification: NotificationContentReview) => {
            await updateNotification({
                notificationId: notification.notificationId,
                resourceType: notification.resourceType,
                toUpdate: { viewed: true },
            });

            track({
                name: EventName.NOTIFICATIONS_ITEM_CLICKED,
                properties: {
                    resourceType: notification.resourceType,
                    event: notification.metadata.event,
                    projectUuid: notification.metadata.projectUuid,
                    requestUuid: notification.metadata.requestUuid,
                },
            });

            if (notification.url) {
                void navigate(notification.url);
            }
        },
        [navigate, track, updateNotification],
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
                        icon={IconClipboardCheck}
                        color="indigo"
                        title={'Content review'}
                        description={notification.message}
                        viewed={notification.viewed}
                        createdAt={notification.createdAt}
                    />
                </Menu.Item>
            ))}
        </>
    );
};
