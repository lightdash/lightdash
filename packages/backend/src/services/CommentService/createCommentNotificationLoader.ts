import {
    NotFoundError,
    type DashboardDAO,
    type DashboardTile,
    type NotificationCategory,
    type NotificationReason,
} from '@lightdash/common';
import type { CommentModel } from '../../models/CommentModel/CommentModel';
import type { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import type { UserModel } from '../../models/UserModel';
import type { NotificationLoader } from '../NotificationsService/NotificationLoader';
import type { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { findCommentViewer } from './findCommentViewer';

type Dependencies = {
    commentModel: Pick<CommentModel, 'getComment'>;
    dashboardModel: Pick<DashboardModel, 'getByIdOrSlug'>;
    userModel: Pick<
        UserModel,
        'getUserDetailsByUuid' | 'findSessionUserAndOrgByUuid'
    >;
    spacePermissionService: Pick<SpacePermissionService, 'resolveAccess'>;
};

const ACTIONS: Record<
    NotificationReason<NotificationCategory.COMMENTS>,
    string
> = {
    mention: 'mentioned you',
};

const getTileName = ({ properties }: DashboardTile): string | null =>
    properties.title ||
    ('chartName' in properties && properties.chartName) ||
    null;

const getCommentsPath = (dashboard: DashboardDAO, tile: DashboardTile) => {
    // Comments only open when the tile's own tab is showing
    const tab = tile.tabUuid ? `/tabs/${tile.tabUuid}` : '';
    return `/projects/${dashboard.projectUuid}/dashboards/${dashboard.uuid}/view${tab}?tileUuid=${tile.uuid}`;
};

export const createCommentNotificationLoader =
    (
        dependencies: Dependencies,
    ): NotificationLoader<NotificationCategory.COMMENTS> =>
    async ({ actorUserUuid, source }) => {
        const { commentModel, dashboardModel, userModel } = dependencies;
        try {
            const [dashboard, comment, author] = await Promise.all([
                dashboardModel.getByIdOrSlug(source.dashboardUuid),
                commentModel.getComment(
                    source.dashboardUuid,
                    source.commentUuid,
                ),
                userModel.getUserDetailsByUuid(actorUserUuid),
            ]);
            const tile = dashboard.tiles.find(
                ({ uuid }) => uuid === source.dashboardTileUuid,
            );
            if (!tile) return null;

            return {
                getContent: (reason) => ({
                    title: `${author.firstName} ${author.lastName} ${ACTIONS[reason]} in "${dashboard.name}"`,
                    body: comment.text,
                    subject: {
                        type: 'dashboardTile',
                        dashboardName: dashboard.name,
                        tileName: getTileName(tile),
                    },
                    link: {
                        label: 'View comment',
                        path: getCommentsPath(dashboard, tile),
                    },
                }),
                findViewer: (userUuid) =>
                    findCommentViewer(dependencies, userUuid, dashboard),
            };
        } catch (error) {
            if (error instanceof NotFoundError) return null;
            throw error;
        }
    };
