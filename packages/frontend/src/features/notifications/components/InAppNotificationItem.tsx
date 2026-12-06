import { type NotificationInApp } from '@lightdash/common';
import { Menu } from '@mantine/core';
import {
    IconAlertTriangle,
    IconBell,
    IconMessageCircle,
    IconPlayerPause,
} from '@tabler/icons-react';
import { type FC, type MouseEvent } from 'react';
import { useHref, useNavigate } from 'react-router';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import { isRootRelativePath } from '../../../utils/redirectUrl';
import { useUpdateNotification } from '../hooks/useNotifications';
import { NotificationRowContent } from './NotificationRowContent';

export const InAppNotificationItem: FC<{
    notification: NotificationInApp;
}> = ({ notification }) => {
    const { mutateAsync } = useUpdateNotification();
    const { track } = useTracking();
    const navigate = useNavigate();
    const { title, severity, subject } = notification.metadata;
    const path = isRootRelativePath(notification.url) ? notification.url : null;
    const href = useHref(path ?? '/');
    const canNavigate = path !== null && isRootRelativePath(href);
    const params = path
        ? new URL(path, window.location.href).searchParams
        : null;
    const isSheetsSync =
        params?.get('isSync') === 'true' && !!params.get('scheduler_uuid');
    const isWarning = severity === 'warning';
    const getLook = () => {
        if (isWarning) return { icon: IconAlertTriangle, color: 'orange' };
        if (isSheetsSync) return { icon: IconPlayerPause, color: 'orange' };
        if (subject) return { icon: IconMessageCircle, color: 'blue' };
        return { icon: IconBell, color: 'gray' };
    };
    return (
        <Menu.Item
            p={0}
            component={canNavigate ? 'a' : 'button'}
            href={canNavigate ? href : undefined}
            onClick={(
                event: MouseEvent<HTMLAnchorElement | HTMLButtonElement>,
            ) => {
                if (subject) {
                    track({
                        name: EventName.NOTIFICATIONS_COMMENTS_ITEM_CLICKED,
                        properties: {
                            dashboardUuid: subject.dashboardUuid,
                            dashboardTileUuid: subject.dashboardTileUuid,
                        },
                    });
                }
                const markViewed = mutateAsync({
                    notificationId: notification.notificationId,
                    resourceType: notification.resourceType,
                    toUpdate: { viewed: true },
                });
                if (
                    !canNavigate ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                ) {
                    void markViewed.catch(() => undefined);
                    return;
                }
                event.preventDefault();
                // Remount editors that read the scheduler deep link only when they open.
                const openLink = () =>
                    subject ? navigate(path) : window.location.assign(href);
                void markViewed.then(openLink, openLink);
            }}
        >
            <NotificationRowContent
                {...getLook()}
                iconLabel={isWarning ? 'Warning' : undefined}
                title={title}
                description={notification.message}
                viewed={notification.viewed}
                createdAt={notification.createdAt}
            />
        </Menu.Item>
    );
};
