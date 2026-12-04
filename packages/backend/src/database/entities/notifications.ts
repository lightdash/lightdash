import {
    type NotificationAiCreditAllowance,
    type NotificationAiReview,
    type NotificationChannelId,
    type NotificationContentReview,
    type NotificationInApp,
    type NotificationReason,
    type NotificationSubjectRef,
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

export type DbInAppNotificationMetadata = Omit<
    NotificationInApp['metadata'],
    'subject'
> & {
    organizationUuid: string;
    message: string;
    path: string | null;
    /** Missing on notices that no notification event raised. */
    event?: { reason: NotificationReason; subject: NotificationSubjectRef };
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

export type NotificationSkipReason =
    | 'recipient_inactive'
    | 'recipient_email_not_verified'
    | 'channel_unavailable';

export type NotificationMessageOutcome =
    | { status: 'sent' }
    | { status: 'skipped'; reason: NotificationSkipReason }
    | { status: 'failed'; reason: string };

type DbNotificationMessage = {
    notification_uuid: string;
    channel: NotificationChannelId;
    organization_uuid: string;
    user_uuid: string;
    /** Stays `sending` when the job was interrupted: the message may have arrived. */
    status: 'sending' | NotificationMessageOutcome['status'];
    status_reason: string | null;
    created_at: Date;
};

export type NotificationMessagesTable = Knex.CompositeTableType<
    DbNotificationMessage,
    Omit<DbNotificationMessage, 'created_at'>,
    Pick<DbNotificationMessage, 'status' | 'status_reason'>
>;
