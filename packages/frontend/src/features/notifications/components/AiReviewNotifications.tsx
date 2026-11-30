import { type NotificationAiReview } from '@lightdash/common';
import { Menu } from '@mantine/core';
import { IconSparkles } from '@tabler/icons-react';
import { useCallback, type FC } from 'react';
import { useNavigate } from 'react-router';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import { useUpdateNotification } from '../hooks/useNotifications';
import { NotificationRowContent } from './NotificationRowContent';

type Props = {
    notifications: NotificationAiReview[];
};

export const AiReviewNotifications: FC<Props> = ({ notifications }) => {
    const { track } = useTracking();
    const navigate = useNavigate();
    const { mutateAsync: updateNotification } = useUpdateNotification();

    const handleOnNotificationClick = useCallback(
        async (notification: NotificationAiReview) => {
            await updateNotification({
                notificationId: notification.notificationId,
                resourceType: notification.resourceType,
                toUpdate: {
                    viewed: true,
                },
            });

            track({
                name: EventName.NOTIFICATIONS_ITEM_CLICKED,
                properties: {
                    resourceType: notification.resourceType,
                    event: notification.metadata.event,
                    projectUuid: notification.metadata.projectUuid,
                    fingerprint: notification.metadata.fingerprint,
                    count: notification.metadata.count,
                },
            });

            void navigate(notification.url ?? '/generalSettings/ai/reviews');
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
                        icon={IconSparkles}
                        color="violet"
                        title={'AI review'}
                        description={notification.message}
                        viewed={notification.viewed}
                        createdAt={notification.createdAt}
                    />
                </Menu.Item>
            ))}
        </>
    );
};
