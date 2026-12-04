import type {
    NotificationCategory,
    NotificationChannelId,
    NotificationReason,
} from '@lightdash/common';
import { Knex } from 'knex';

export const NotificationPreferencesTableName = 'notification_preferences';

export type DbNotificationPreference = {
    notification_preference_uuid: string;
    scope_type: 'organization' | 'user';
    scope_uuid: string;
    organization_uuid: string;
    category: NotificationCategory;
    /** null means every reason. */
    reason: NotificationReason | null;
    channel: NotificationChannelId;
    enabled: boolean;
    created_at: Date;
    updated_at: Date;
};

export type NotificationPreferencesTable = Knex.CompositeTableType<
    DbNotificationPreference,
    Omit<
        DbNotificationPreference,
        'notification_preference_uuid' | 'created_at' | 'updated_at'
    >,
    Pick<DbNotificationPreference, 'enabled' | 'updated_at'>
>;
