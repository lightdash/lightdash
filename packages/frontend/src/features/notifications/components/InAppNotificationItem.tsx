import { type NotificationInApp } from '@lightdash/common';
import { Menu } from '@mantine/core';
import {
    IconAlertTriangle,
    IconBell,
    IconPlayerPause,
} from '@tabler/icons-react';
import { type FC, type MouseEvent } from 'react';
import { useHref } from 'react-router';
import { isRootRelativePath } from '../../../utils/redirectUrl';
import { useUpdateNotification } from '../hooks/useNotifications';
import { NotificationRowContent } from './NotificationRowContent';

export const InAppNotificationItem: FC<{
    notification: NotificationInApp;
}> = ({ notification }) => {
    const { mutateAsync } = useUpdateNotification();
    const path = isRootRelativePath(notification.url) ? notification.url : null;
    const href = useHref(path ?? '/');
    const canNavigate = path !== null && isRootRelativePath(href);
    const params = path
        ? new URL(path, window.location.href).searchParams
        : null;
    const isSheetsSync =
        params?.get('isSync') === 'true' && !!params.get('scheduler_uuid');
    const defaultIcon = isSheetsSync ? IconPlayerPause : IconBell;
    const isWarning = notification.metadata.severity === 'warning';
    return (
        <Menu.Item
            p={0}
            component={canNavigate ? 'a' : 'button'}
            href={canNavigate ? href : undefined}
            onClick={(
                event: MouseEvent<HTMLAnchorElement | HTMLButtonElement>,
            ) => {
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
                const openLink = () => window.location.assign(href);
                void markViewed.then(openLink, openLink);
            }}
        >
            <NotificationRowContent
                icon={isWarning ? IconAlertTriangle : defaultIcon}
                iconLabel={isWarning ? 'Warning' : undefined}
                color={isWarning || isSheetsSync ? 'orange' : 'gray'}
                title={notification.metadata.title}
                description={notification.message}
                viewed={notification.viewed}
                createdAt={notification.createdAt}
            />
        </Menu.Item>
    );
};
