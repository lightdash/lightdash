import { type NotificationCategory } from './notificationPreferences';

type NotificationCategories = {
    [NotificationCategory.COMMENTS]: {
        reason: 'mention';
        source: {
            commentUuid: string;
            dashboardUuid: string;
            dashboardTileUuid: string;
        };
    };
};

export type NotificationReason<
    C extends NotificationCategory = NotificationCategory,
> = NotificationCategories[C]['reason'];

/** Only ids, because events are queued: content is loaded when they are handled. */
export type NotificationEvent<
    C extends NotificationCategory = NotificationCategory,
> = {
    [Category in C]: {
        category: Category;
        /** Identifies the event, so handling it twice notifies once. */
        eventKey: string;
        organizationUuid: string;
        projectUuid: string;
        actorUserUuid: string;
        source: NotificationCategories[Category]['source'];
        recipients: {
            userUuid: string;
            reason: NotificationReason<Category>;
        }[];
    };
}[C];
