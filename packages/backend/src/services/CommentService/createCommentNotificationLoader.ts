import {
    NotFoundError,
    type NotificationCategory,
    type NotificationReason,
    type NotificationSubject,
} from '@lightdash/common';
import type { CommentModel } from '../../models/CommentModel/CommentModel';
import type { UserModel } from '../../models/UserModel';
import type { NotificationCategoryLoader } from '../NotificationsService/NotificationLoaders';
import { canRecipientViewComments } from './canRecipientViewComments';

const ACTIONS: Record<
    NotificationReason<NotificationCategory.COMMENTS>,
    string
> = {
    mention: 'mentioned you',
};

const getCommentsPath = ({
    projectUuid,
    dashboardUuid,
    dashboardTileUuid,
    tabUuid,
}: NotificationSubject<'dashboardTile'>) => {
    // Comments only open when the tile's own tab is showing
    const tab = tabUuid ? `/tabs/${tabUuid}` : '';
    return `/projects/${projectUuid}/dashboards/${dashboardUuid}/view${tab}?tileUuid=${dashboardTileUuid}`;
};

export const createCommentNotificationLoader =
    ({
        commentModel,
        userModel,
    }: {
        commentModel: Pick<CommentModel, 'getComment'>;
        userModel: Pick<UserModel, 'getUserDetailsByUuid'>;
    }): NotificationCategoryLoader<NotificationCategory.COMMENTS> =>
    async (event, subject) => {
        try {
            const [comment, author] = await Promise.all([
                commentModel.getComment(
                    subject.dashboardUuid,
                    event.source.commentUuid,
                ),
                userModel.getUserDetailsByUuid(event.actorUserUuid),
            ]);
            return {
                getWords: (reason) => ({
                    title: `${author.firstName} ${author.lastName} ${ACTIONS[reason]} in "${subject.dashboardName}"`,
                    body: comment.text,
                    link: {
                        label: 'View comment',
                        path: getCommentsPath(subject),
                    },
                }),
                canView: (recipient) =>
                    canRecipientViewComments(recipient, subject),
            };
        } catch (error) {
            if (error instanceof NotFoundError) return null;
            throw error;
        }
    };
