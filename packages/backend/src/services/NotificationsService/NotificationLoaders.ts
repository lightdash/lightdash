import type {
    NotificationCategory,
    NotificationEvent,
    NotificationReason,
    NotificationSubject,
    NotificationSubjectKind,
    NotificationSubjectRef,
    SessionUser,
} from '@lightdash/common';
import type { NotificationWords } from './channels/NotificationChannel';

/** Returns null when the subject no longer exists. */
export type NotificationSubjectLoader<K extends NotificationSubjectKind> = (
    ref: NotificationSubjectRef<K>,
) => Promise<{
    subject: NotificationSubject<K>;
    canView(recipient: SessionUser): Promise<boolean>;
} | null>;

/** Returns null when what happened no longer exists, such as a deleted comment. */
export type NotificationCategoryLoader<C extends NotificationCategory> = (
    event: NotificationEvent<C>,
    subject: NotificationSubject<NotificationEvent<C>['subject']['kind']>,
) => Promise<{
    getWords(reason: NotificationReason<C>): NotificationWords;
    canView(recipient: SessionUser): boolean;
} | null>;

export type NotificationLoaders = {
    subjects: {
        [K in NotificationSubjectKind]: NotificationSubjectLoader<K>;
    };
    categories: {
        [C in NotificationCategory]: NotificationCategoryLoader<C>;
    };
};
