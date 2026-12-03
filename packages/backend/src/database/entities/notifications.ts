import {
    type NotificationAiCreditAllowance,
    type NotificationAiReview,
    type NotificationChannelId,
    type NotificationContentReview,
    type NotificationInApp,
} from '@lightdash/common';
import { Knex } from 'knex';

export enum DbNotificationResourceType {
    DashboardComments = 'dashboard_comments',
    InApp = 'in_app',
    AiReviewItem = 'ai_review_item',
    ContentReviewRequest = 'content_review_request',
    AiCreditAllowance = 'ai_credit_allowance',
}

export const NotificationsTableName = 'notifications';

export type DbNotificationDashboardTileCommentMetadata = {
    dashboard_uuid: string;
    dashboard_name: string;
    dashboard_tile_uuid: string;
    dashboard_tile_name: string;
};

export type DbInAppNotificationMetadata = NotificationInApp['metadata'] & {
    organizationUuid: string;
    message: string;
    path: string | null;
};

type DbNotifications = {
    notification_id: string;
    created_at: Date;
    viewed: boolean;
    user_uuid: string;
    resource_uuid: string | null;
    message: string | null;
    url: string | null;
    resource_type: DbNotificationResourceType;
    metadata:
        | DbNotificationDashboardTileCommentMetadata
        | NotificationAiReview['metadata']
        | NotificationContentReview['metadata']
        | DbInAppNotificationMetadata
        | NotificationAiCreditAllowance['metadata']
        | null;
};

type DbNotificationsInsertComment = Pick<
    DbNotifications,
    'user_uuid' | 'resource_uuid' | 'resource_type' | 'message' | 'url'
> & {
    notification_id?: string;
    metadata: string; // JSON string
};

type DbNotificationsUpdate = Pick<DbNotifications, 'viewed'>;

export type NotificationsTable = Knex.CompositeTableType<
    DbNotifications,
    DbNotificationsInsertComment,
    DbNotificationsUpdate
>;

export const NotificationMessagesTableName = 'notification_messages';

type DbNotificationMessage = {
    notification_uuid: string;
    channel: NotificationChannelId;
    organization_uuid: string;
    user_uuid: string;
    status: 'sent' | 'skipped' | 'failed';
    status_reason: string | null;
    created_at: Date;
};

export type NotificationMessagesTable = Knex.CompositeTableType<
    DbNotificationMessage,
    Omit<DbNotificationMessage, 'created_at'>,
    Pick<DbNotificationMessage, 'status' | 'status_reason'>
>;
