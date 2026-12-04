export enum NotificationCategory {
    COMMENTS = 'comments',
}

export enum NotificationChannelId {
    /** Always gets the notification, so it is not a switchable channel. */
    IN_APP = 'inApp',
    EMAIL = 'email',
}

export type SwitchableChannelId = Exclude<
    NotificationChannelId,
    NotificationChannelId.IN_APP
>;

export type NotificationPreference = {
    category: NotificationCategory;
    channel: SwitchableChannelId;
    enabled: boolean;
};

export type OrganizationNotificationPreference = NotificationPreference & {
    /** Whether the channel is set up, so turning it on has an effect. */
    available: boolean;
};

export type ApiNotificationPreferencesResponse = {
    status: 'ok';
    results: OrganizationNotificationPreference[];
};

/** People can only turn off what their organization has on. */
export type UserNotificationPreference = Omit<
    NotificationPreference,
    'enabled'
> & {
    status: 'on' | 'off' | 'off_for_organization' | 'channel_unavailable';
};

export type ApiUserNotificationPreferencesResponse = {
    status: 'ok';
    results: UserNotificationPreference[];
};

export const NOTIFICATION_SETTINGS_PATH = '/generalSettings/notifications';
