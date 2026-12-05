import { useMemo } from 'react';
import useDashboardContext from '../../../providers/Dashboard/useDashboardContext';
import { useUnreadCommentNotifications } from './useUnreadCommentNotifications';

/**
 * Dashboard-wide view of the comment state the tiles otherwise expose one at
 * a time: how many open threads there are, and which comment notifications
 * for this dashboard the user has not looked at yet.
 */
export const useDashboardCommentsSummary = () => {
    const dashboardUuid = useDashboardContext((c) => c.dashboard?.uuid);
    const canViewDashboardComments = !!useDashboardContext(
        (c) => c.dashboardCommentsCheck?.canViewDashboardComments,
    );
    const dashboardComments = useDashboardContext((c) => c.dashboardComments);

    const openThreadCount = useMemo(
        () =>
            Object.values(dashboardComments ?? {}).reduce(
                (total, threads) => total + threads.length,
                0,
            ),
        [dashboardComments],
    );

    const { unreadCount, markAllAsViewed } = useUnreadCommentNotifications({
        dashboardUuid,
        dashboardTileUuid: null,
        enabled: canViewDashboardComments,
    });

    return {
        canViewDashboardComments,
        openThreadCount,
        unreadCount,
        markAllAsViewed,
    };
};
