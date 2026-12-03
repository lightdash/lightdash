import { subject } from '@casl/ability';
import {
    ApiNotificationResourceType,
    ApiNotificationUpdateParams,
    assertUnreachable,
    ForbiddenError,
    Notification,
    type NotificationPreference,
    type RegisteredAccount,
    type SessionUser,
} from '@lightdash/common';
import type { NotificationPreferencesModel } from '../../models/NotificationPreferencesModel';
import { NotificationsModel } from '../../models/NotificationsModel/NotificationsModel';
import { BaseService } from '../BaseService';

type NotificationsServiceArguments = {
    notificationsModel: NotificationsModel;
    notificationPreferencesModel: NotificationPreferencesModel;
};

export class NotificationsService extends BaseService {
    private readonly notificationsModel: NotificationsModel;

    private readonly notificationPreferencesModel: NotificationPreferencesModel;

    constructor(args: NotificationsServiceArguments) {
        super();
        this.notificationsModel = args.notificationsModel;
        this.notificationPreferencesModel = args.notificationPreferencesModel;
    }

    private assertCanManageOrganization(account: RegisteredAccount): string {
        const organizationUuid = account.organization?.organizationUuid;
        if (
            !organizationUuid ||
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('Organization', { organizationUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        return organizationUuid;
    }

    async getOrganizationPreferences(
        account: RegisteredAccount,
    ): Promise<NotificationPreference[]> {
        const organizationUuid = this.assertCanManageOrganization(account);
        return this.notificationPreferencesModel.getOrganizationPreferences(
            organizationUuid,
        );
    }

    async updateOrganizationPreference(
        account: RegisteredAccount,
        preference: NotificationPreference,
    ): Promise<NotificationPreference[]> {
        const organizationUuid = this.assertCanManageOrganization(account);
        await this.notificationPreferencesModel.upsertOrganizationPreference(
            organizationUuid,
            preference,
        );
        return this.notificationPreferencesModel.getOrganizationPreferences(
            organizationUuid,
        );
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
