import {
    ApiNotificationResourceType,
    ApiNotificationUpdateParams,
    assertUnreachable,
    Notification,
    type SessionUser,
} from '@lightdash/common';
import { NotificationsModel } from '../../models/NotificationsModel/NotificationsModel';
import { BaseService } from '../BaseService';

type NotificationsServiceArguments = {
    notificationsModel: NotificationsModel;
};

export class NotificationsService extends BaseService {
    notificationsModel: NotificationsModel;

    constructor({ notificationsModel }: NotificationsServiceArguments) {
        super();
        this.notificationsModel = notificationsModel;
    }

    async getNotifications(
        {
            userUuid,
            organizationUuid,
        }: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
        type: ApiNotificationResourceType,
    ): Promise<Notification[]> {
        switch (type) {
            case ApiNotificationResourceType.InApp:
                return organizationUuid
                    ? this.notificationsModel.getInAppNotifications({
                          userUuid,
                          organizationUuid,
                      })
                    : [];
            case ApiNotificationResourceType.DashboardComments:
                return this.notificationsModel.getDashboardCommentNotifications(
                    userUuid,
                );
            case ApiNotificationResourceType.AiReview:
                return this.notificationsModel.getAiReviewNotifications(
                    userUuid,
                );
            case ApiNotificationResourceType.ContentReview:
                return this.notificationsModel.getContentReviewNotifications(
                    userUuid,
                );
            case ApiNotificationResourceType.AiCreditAllowance:
                return this.notificationsModel.getAiCreditAllowanceNotifications(
                    userUuid,
                );
            default:
                return assertUnreachable(
                    type,
                    `Unknown notification resource type ${type}`,
                );
        }
    }

    async updateNotification(
        userUuid: string,
        notificationId: string,
        updateData: ApiNotificationUpdateParams,
    ): Promise<number> {
        return this.notificationsModel.updateNotification(
            userUuid,
            notificationId,
            updateData,
        );
    }
}
