export enum NotificationCategory {
    COMMENTS = 'comments',
}

/** In-app is missing on purpose: nobody can switch it off. */
export enum NotificationChannelId {
    EMAIL = 'email',
}

export type NotificationPreference = {
    category: NotificationCategory;
    channel: NotificationChannelId;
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
