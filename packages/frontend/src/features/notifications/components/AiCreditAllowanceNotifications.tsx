import { type NotificationAiCreditAllowance } from '@lightdash/common';
import { Menu } from '@mantine/core';
import { IconCoins } from '@tabler/icons-react';
import { useCallback, type FC } from 'react';
import { useNavigate } from 'react-router';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import { useUpdateNotification } from '../hooks/useNotifications';
import { NotificationRowContent } from './NotificationRowContent';

type Props = {
    notifications: NotificationAiCreditAllowance[];
};

export const AiCreditAllowanceNotifications: FC<Props> = ({
    notifications,
}) => {
    const { track } = useTracking();
    const navigate = useNavigate();
    const { mutateAsync: updateNotification } = useUpdateNotification();

    const handleOnNotificationClick = useCallback(
        async (notification: NotificationAiCreditAllowance) => {
            await updateNotification({
                notificationId: notification.notificationId,
                resourceType: notification.resourceType,
                toUpdate: { viewed: true },
            });

            track({
                name: EventName.NOTIFICATIONS_ITEM_CLICKED,
                properties: {
                    resourceType: notification.resourceType,
                    thresholdPercent: notification.metadata.thresholdPercent,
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
                        icon={IconCoins}
                        color="teal"
                        title={'AI credit allowance'}
                        description={notification.message}
                        viewed={notification.viewed}
                        createdAt={notification.createdAt}
                    />
                </Menu.Item>
            ))}
        </>
    );
};
