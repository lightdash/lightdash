import {
    NotificationResourceType,
    type NotificationDashboardComment,
    type NotificationInApp,
} from '@lightdash/common';
import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useUnreadCommentNotifications } from './useUnreadCommentNotifications';

const base = {
    createdAt: new Date(),
    viewed: false,
    resourceUuid: undefined,
    url: undefined,
    message: 'Weekly revenue',
};

const inApp = (
    notificationId: string,
    subject: NotificationInApp['metadata']['subject'],
    viewed = false,
): NotificationInApp => ({
    ...base,
    notificationId,
    viewed,
    resourceType: NotificationResourceType.InApp,
    metadata: { title: 'Ada commented', subject },
});

const tile = (dashboardUuid: string, dashboardTileUuid: string) => ({
    kind: 'dashboardTile' as const,
    dashboardUuid,
    dashboardTileUuid,
});

const olderComment: NotificationDashboardComment = {
    ...base,
    notificationId: 'older',
    resourceType: NotificationResourceType.DashboardComments,
    metadata: {
        dashboardUuid: 'dashboard',
        dashboardName: 'Weekly revenue',
        dashboardTileUuid: 'tile',
        dashboardTileName: 'Orders',
    },
};

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('../../notifications/hooks/useNotifications', () => ({
    useUpdateNotification: () => ({ mutate: update }),
    useGetNotifications: (type: NotificationResourceType) => ({
        data:
            type === NotificationResourceType.InApp
                ? [
                      inApp('tile', tile('dashboard', 'tile')),
                      inApp('read', tile('dashboard', 'tile'), true),
                      inApp('other tile', tile('dashboard', 'other')),
                      inApp('other dashboard', tile('duplicate', 'tile')),
                      inApp('not about content', null),
                  ]
                : [olderComment],
    }),
}));

const renderUnread = (dashboardTileUuid: string | null) =>
    renderHook(() =>
        useUnreadCommentNotifications({
            dashboardUuid: 'dashboard',
            dashboardTileUuid,
            enabled: true,
        }),
    ).result.current;

it('counts and marks a tile’s unread notifications, older ones included', () => {
    const { unreadCount, markAllAsViewed } = renderUnread('tile');
    markAllAsViewed();

    expect(unreadCount).toBe(2);
    expect(
        update.mock.calls.map(([{ notificationId }]) => notificationId).sort(),
    ).toEqual(['older', 'tile']);
});

it('counts the whole dashboard without a tile', () => {
    expect(renderUnread(null).unreadCount).toBe(3);
});
