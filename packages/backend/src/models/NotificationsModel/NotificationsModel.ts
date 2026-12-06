import {
    ApiNotificationResourceType,
    ApiNotificationUpdateParams,
    NotificationAiCreditAllowance,
    NotificationAiReview,
    NotificationCategory,
    NotificationContentReview,
    NotificationDashboardComment,
    NotificationInApp,
    type NotificationDigestKey,
    type NotificationEvent,
    type NotificationEventKey,
    type NotificationReason,
    type NotificationSubjectRef,
    type SwitchableChannelId,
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

export type RecordNotification = {
    organizationUuid: UUID;
    userUuid: UUID;
    category: NotificationCategory;
    type: string;
    eventKey: NotificationEventKey;
    reason: NotificationReason;
    subject: NotificationSubjectRef;
    title: string;
    message: string;
    path: string;
};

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
        await this.insertInAppNotification(
            notificationId ??
                uuidV5(
                    JSON.stringify([userUuid, eventKey]),
                    metadata.organizationUuid,
                ),
            userUuid,
            metadata,
        );
    }

    /** Recording a notification again keeps the first one and its read state. */
    async recordNotification({
        userUuid,
        category,
        type,
        eventKey,
        reason,
        subject,
        ...metadata
    }: RecordNotification): Promise<UUID> {
        const notificationUuid = uuidV5(
            JSON.stringify([userUuid, category, type, eventKey]),
            metadata.organizationUuid,
        );
        await this.insertInAppNotification(notificationUuid, userUuid, {
            ...metadata,
            event: { reason, subject },
        });
        return notificationUuid;
    }

    private async insertInAppNotification(
        notificationUuid: UUID,
        userUuid: UUID,
        metadata: DbInAppNotificationMetadata,
    ): Promise<void> {
        await this.database(NotificationsTableName)
            .insert({
                notification_id: notificationUuid,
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
            const { title, message, path, severity, event } =
                row.metadata as DbInAppNotificationMetadata;
            return {
                notificationId: row.notification_id,
                resourceType: ApiNotificationResourceType.InApp,
                createdAt: row.created_at,
                viewed: row.viewed,
                resourceUuid: undefined,
                url: path ?? undefined,
                message,
                metadata: { title, severity, subject: event?.subject ?? null },
            };
        });
    }

    /** Adding the same message again keeps the first one. */
    async addWaitingMessage({
        notificationUuid,
        event,
        ...recipient
    }: NotificationDigestKey & {
        notificationUuid: UUID;
        event: NotificationEvent;
    }): Promise<void> {
        await this.database(NotificationMessagesTableName)
            .insert({
                notification_uuid: notificationUuid,
                channel: recipient.channel,
                organization_uuid: recipient.organizationUuid,
                user_uuid: recipient.userUuid,
                status: 'waiting',
                status_reason: null,
                event: JSON.stringify(event),
            })
            .onConflict(['notification_uuid', 'channel'])
            .ignore();
    }

    async getWaitingMessages(
        recipient: NotificationDigestKey,
    ): Promise<{ notificationUuid: UUID; event: unknown; createdAt: Date }[]> {
        const rows = await this.database(NotificationMessagesTableName)
            .select('notification_uuid', 'event', 'created_at')
            .where(NotificationsModel.toDigestColumns(recipient))
            .andWhere('status', 'waiting')
            .orderBy('created_at');
        return rows.map((row) => ({
            notificationUuid: row.notification_uuid,
            event: row.event,
            createdAt: row.created_at,
        }));
    }

    /** Returns the messages this call claimed, leaving out any claimed elsewhere. */
    async claimMessages(
        recipient: NotificationDigestKey,
        notificationUuids: UUID[],
    ): Promise<UUID[]> {
        const claimed = await this.database(NotificationMessagesTableName)
            .where(NotificationsModel.toDigestColumns(recipient))
            .andWhere('status', 'waiting')
            .whereIn('notification_uuid', notificationUuids)
            .update({ status: 'sending', claimed_at: new Date() })
            .returning('notification_uuid');
        return claimed.map((row) => row.notification_uuid);
    }

    async recordMessageOutcome(
        {
            channel,
            notificationUuids,
        }: { channel: SwitchableChannelId; notificationUuids: UUID[] },
        outcome: NotificationMessageOutcome,
    ): Promise<void> {
        await this.database(NotificationMessagesTableName)
            .where({ channel })
            .whereIn('notification_uuid', notificationUuids)
            .update({
                status: outcome.status,
                status_reason:
                    outcome.status === 'sent' ? null : outcome.reason,
            });
    }

    private static toDigestColumns({
        organizationUuid,
        userUuid,
        channel,
    }: NotificationDigestKey) {
        return {
            organization_uuid: organizationUuid,
            user_uuid: userUuid,
            channel,
        };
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
