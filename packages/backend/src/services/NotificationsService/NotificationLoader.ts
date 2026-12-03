import type {
    NotificationCategory,
    NotificationEvent,
    NotificationReason,
    SessionUser,
    UUID,
} from '@lightdash/common';
import type { NotificationContent } from './channels/NotificationChannel';

type LoadedNotification<C extends NotificationCategory> = {
    getContent(reason: NotificationReason<C>): NotificationContent;
    /** Returns the user if they can see the content now, otherwise null. */
    findViewer(userUuid: UUID): Promise<SessionUser | null>;
};

/** Returns null when what the event is about no longer exists. */
export type NotificationLoader<C extends NotificationCategory> = (
    event: NotificationEvent<C>,
) => Promise<LoadedNotification<C> | null>;

export type NotificationLoaders = {
    [C in NotificationCategory]: NotificationLoader<C>;
};
