import {
    ApiNotificationResourceType,
    ApiNotificationUpdateParams,
    Comment,
    DashboardDAO,
    DashboardTile,
    LightdashUser,
    NotificationAiCreditAllowance,
    NotificationAiReview,
    NotificationCategory,
    NotificationChannelId,
    NotificationContentReview,
    NotificationDashboardComment,
    NotificationInApp,
    type NotificationEventKey,
    type UUID,
} from '@lightdash/common';
import { Knex } from 'knex';
import { v5 as uuidV5 } from 'uuid';
import {
    DbNotificationDashboardTileCommentMetadata,
    DbNotificationResourceType,
    NotificationMessagesTableName,
    NotificationsTableName,
    type DbInAppNotificationMetadata,
    type NotificationMessageOutcome,
} from '../../database/entities/notifications';

type NotificationsModelArguments = {
    database: Knex;
};

export type CreateInAppNotification = DbInAppNotificationMetadata & {
    userUuid: string;
} & (
        | { eventKey: string; notificationId?: never }
        | { notificationId: string; eventKey?: never }
    );

export type NotificationMessageKey = {
    organizationUuid: UUID;
    userUuid: UUID;
    category: NotificationCategory;
    type: string;
    eventKey: NotificationEventKey;
    channel: NotificationChannelId;
};

const getMessageNotificationUuid = ({
    organizationUuid,
    userUuid,
    category,
    type,
    eventKey,
}: NotificationMessageKey): string =>
    uuidV5(
        JSON.stringify([userUuid, category, type, eventKey]),
        organizationUuid,
    );

export class NotificationsModel {
    private readonly database: Knex;

    constructor(args: NotificationsModelArguments) {
        this.database = args.database;
    }

    async getDashboardCommentNotifications(
        userUuid: string,
    ): Promise<NotificationDashboardComment[]> {
        const notifications = await this.database(NotificationsTableName)
            .select()
            .where(`${NotificationsTableName}.user_uuid`, userUuid)
            .andWhere(
                `${NotificationsTableName}.resource_type`,
                DbNotificationResourceType.DashboardComments,
            )
            .orderBy(`${NotificationsTableName}.created_at`, 'desc');

        return notifications.map((notif) => {
            const metadata =
                notif.metadata as DbNotificationDashboardTileCommentMetadata | null;

            return {
                notificationId: notif.notification_id,
                resourceType: ApiNotificationResourceType.DashboardComments,
                message: notif.message ?? undefined,
                url: notif.url ?? undefined,
                viewed: notif.viewed,
                createdAt: notif.created_at,
                resourceUuid: notif.resource_uuid ?? undefined,
                metadata: metadata
                    ? {
                          dashboardUuid: metadata.dashboard_uuid,
                          dashboardName: metadata.dashboard_name,
                          dashboardTileUuid: metadata.dashboard_tile_uuid,
                          dashboardTileName: metadata.dashboard_tile_name,
                      }
                    : undefined,
            };
        });
    }

    async getAiReviewNotifications(
        userUuid: string,
    ): Promise<NotificationAiReview[]> {
        const notifications = await this.database(NotificationsTableName)
            .select()
            .where(`${NotificationsTableName}.user_uuid`, userUuid)
            .andWhere(
                `${NotificationsTableName}.resource_type`,
                DbNotificationResourceType.AiReviewItem,
            )
            .orderBy(`${NotificationsTableName}.created_at`, 'desc');

        return notifications.map((notif) => ({
            notificationId: notif.notification_id,
            resourceType: ApiNotificationResourceType.AiReview,
            message: notif.message ?? undefined,
            url: notif.url ?? undefined,
            viewed: notif.viewed,
            createdAt: notif.created_at,
            resourceUuid: notif.resource_uuid ?? undefined,
            metadata: notif.metadata as NotificationAiReview['metadata'],
        }));
    }

    async getContentReviewNotifications(
        userUuid: string,
    ): Promise<NotificationContentReview[]> {
        const notifications = await this.database(NotificationsTableName)
            .select()
            .where(`${NotificationsTableName}.user_uuid`, userUuid)
            .andWhere(
                `${NotificationsTableName}.resource_type`,
                DbNotificationResourceType.ContentReviewRequest,
            )
            .orderBy(`${NotificationsTableName}.created_at`, 'desc');

        return notifications.map((notif) => ({
            notificationId: notif.notification_id,
            resourceType: ApiNotificationResourceType.ContentReview,
            message: notif.message ?? undefined,
            url: notif.url ?? undefined,
            viewed: notif.viewed,
            createdAt: notif.created_at,
            resourceUuid: notif.resource_uuid ?? undefined,
            metadata: notif.metadata as NotificationContentReview['metadata'],
        }));
    }

    async getAiCreditAllowanceNotifications(
        userUuid: string,
    ): Promise<NotificationAiCreditAllowance[]> {
        const notifications = await this.database(NotificationsTableName)
            .select()
            .where(`${NotificationsTableName}.user_uuid`, userUuid)
            .andWhere(
                `${NotificationsTableName}.resource_type`,
                DbNotificationResourceType.AiCreditAllowance,
            )
            .orderBy(`${NotificationsTableName}.created_at`, 'desc');

        return notifications.map((notif) => ({
            notificationId: notif.notification_id,
            resourceType: ApiNotificationResourceType.AiCreditAllowance,
            message: notif.message ?? undefined,
            url: notif.url ?? undefined,
            viewed: notif.viewed,
            createdAt: notif.created_at,
            resourceUuid: notif.resource_uuid ?? undefined,
            metadata:
                notif.metadata as NotificationAiCreditAllowance['metadata'],
        }));
    }

    async createAiCreditAllowanceNotifications({
        userUuids,
        alertUuid,
        metadata,
        message,
        url,
    }: {
        userUuids: string[];
        alertUuid: string;
        metadata: NotificationAiCreditAllowance['metadata'];
        message: string;
        url: string;
    }): Promise<void> {
        if (userUuids.length === 0) return;
        await this.database(NotificationsTableName).insert(
            userUuids.map((userUuid) => ({
                user_uuid: userUuid,
                resource_uuid: alertUuid,
                resource_type: DbNotificationResourceType.AiCreditAllowance,
                message,
                url,
                metadata: JSON.stringify(metadata),
            })),
        );
    }

    async createInAppNotification({
        userUuid,
        eventKey,
        notificationId,
        ...metadata
    }: CreateInAppNotification): Promise<void> {
        await this.database(NotificationsTableName)
            .insert({
                notification_id:
                    notificationId ??
                    uuidV5(
                        JSON.stringify([userUuid, eventKey]),
                        metadata.organizationUuid,
                    ),
                user_uuid: userUuid,
                resource_uuid: null,
                resource_type: DbNotificationResourceType.InApp,
                message: null,
                url: null,
                metadata: JSON.stringify(metadata),
            })
            .onConflict('notification_id')
            .ignore();
    }

    async getInAppNotifications({
        userUuid,
        organizationUuid,
    }: {
        userUuid: string;
        organizationUuid: string;
    }): Promise<NotificationInApp[]> {
        const rows = await this.database(NotificationsTableName)
            .where({
                user_uuid: userUuid,
                resource_type: DbNotificationResourceType.InApp,
            })
            .whereRaw("metadata->>'organizationUuid' = ?", [organizationUuid])
            .orderBy('created_at', 'desc');
        return rows.map((row) => {
            const { title, message, path, severity } =
                row.metadata as DbInAppNotificationMetadata;
            return {
                notificationId: row.notification_id,
                resourceType: ApiNotificationResourceType.InApp,
                createdAt: row.created_at,
                viewed: row.viewed,
                resourceUuid: undefined,
                url: path ?? undefined,
                message,
                metadata: { title, severity },
            };
        });
    }

    /** Returns false when an earlier run already claimed the message. */
    async claimMessage(message: NotificationMessageKey): Promise<boolean> {
        const claimed = await this.database(NotificationMessagesTableName)
            .insert({
                notification_uuid: getMessageNotificationUuid(message),
                channel: message.channel,
                organization_uuid: message.organizationUuid,
                user_uuid: message.userUuid,
                status: 'sending',
                status_reason: null,
            })
            .onConflict(['notification_uuid', 'channel'])
            .ignore()
            .returning('notification_uuid');
        return claimed.length > 0;
    }

    async recordMessageOutcome(
        message: NotificationMessageKey,
        outcome: NotificationMessageOutcome,
    ): Promise<void> {
        await this.database(NotificationMessagesTableName)
            .where({
                notification_uuid: getMessageNotificationUuid(message),
                channel: message.channel,
            })
            .update({
                status: outcome.status,
                status_reason:
                    outcome.status === 'sent' ? null : outcome.reason,
            });
    }

    async updateNotification(
        userUuid: string,
        notificationUuid: string,
        updateData: ApiNotificationUpdateParams,
    ) {
        return this.database(NotificationsTableName)
            .where({ notification_id: notificationUuid, user_uuid: userUuid })
            .update({ viewed: updateData.viewed });
    }

    private static generateDashboardCommentNotificationMessage({
        commentAuthor,
        dashboardName,
        dashboardTileTitle,
        tagged,
    }: {
        commentAuthor: LightdashUser;
        dashboardName: string;
        dashboardTileTitle: string | undefined;
        tagged: boolean;
    }) {
        return `${commentAuthor.firstName} ${commentAuthor.lastName} ${
            tagged ? 'tagged you' : 'commented'
        } in dashboard "${dashboardName}" ${
            dashboardTileTitle ? `in tile "${dashboardTileTitle}"` : ''
        }`;
    }

    async createDashboardCommentNotification({
        userUuid,
        commentAuthor,
        comment,
        usersToNotify,
        dashboard,
        dashboardTile,
    }: {
        userUuid: string;
        commentAuthor: LightdashUser;
        comment: Comment;
        usersToNotify: { userUuid: string; tagged: boolean }[];
        dashboard: DashboardDAO;
        dashboardTile: DashboardTile;
    }) {
        await Promise.all(
            usersToNotify.map(async (mentionUserUuid) => {
                if (mentionUserUuid.userUuid !== userUuid) {
                    await this.database(NotificationsTableName).insert({
                        user_uuid: mentionUserUuid.userUuid,
                        resource_uuid: comment.commentId,
                        resource_type:
                            DbNotificationResourceType.DashboardComments,
                        message:
                            NotificationsModel.generateDashboardCommentNotificationMessage(
                                {
                                    commentAuthor,
                                    dashboardName: dashboard.name,
                                    dashboardTileTitle:
                                        dashboardTile.properties.title ?? '',
                                    tagged: mentionUserUuid.tagged,
                                },
                            ),
                        url: `/dashboards/${dashboard.uuid}`,
                        metadata: JSON.stringify({
                            dashboard_uuid: dashboard.uuid,
                            dashboard_name: dashboard.name,
                            dashboard_tile_uuid: dashboardTile.uuid,
                            dashboard_tile_name:
                                dashboardTile.properties.title ?? '',
                        }),
                    });
                }
            }),
        );
    }

    async createAiReviewNotifications({
        recipients,
        metadata,
        message,
        url,
    }: {
        recipients: { userUuid: string }[];
        metadata: NotificationAiReview['metadata'];
        message: string;
        url: string;
    }): Promise<void> {
        await Promise.all(
            recipients.map(async ({ userUuid }) => {
                await this.database(NotificationsTableName).insert({
                    user_uuid: userUuid,
                    resource_uuid: metadata.fingerprint,
                    resource_type: DbNotificationResourceType.AiReviewItem,
                    message,
                    url,
                    metadata: JSON.stringify(metadata),
                });
            }),
        );
    }

    async createContentReviewNotifications({
        recipients,
        metadata,
        message,
        url,
    }: {
        recipients: { userUuid: string }[];
        metadata: NotificationContentReview['metadata'];
        message: string;
        url: string;
    }): Promise<void> {
        await Promise.all(
            recipients.map(async ({ userUuid }) => {
                await this.database(NotificationsTableName).insert({
                    user_uuid: userUuid,
                    resource_uuid: metadata.requestUuid,
                    resource_type:
                        DbNotificationResourceType.ContentReviewRequest,
                    message,
                    url,
                    metadata: JSON.stringify(metadata),
                });
            }),
        );
    }
}
