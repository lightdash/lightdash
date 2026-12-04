import type {
    NotificationChannelId,
    NotificationSubject,
    SessionUser,
    UUID,
} from '@lightdash/common';
import type { NotificationMessageOutcome } from '../../../database/entities/notifications';

/** Written by the category. Plain text: each channel escapes it for its own format. */
export type NotificationWords = {
    title: string;
    body: string;
    link: { label: string; path: string };
};

export type NotificationContent = NotificationWords & {
    subject: NotificationSubject;
};

export interface NotificationChannel {
    isAvailable(organizationUuid: UUID): Promise<boolean>;
    /** Throwing means the message failed. */
    send(
        recipient: SessionUser,
        content: NotificationContent,
    ): Promise<Exclude<NotificationMessageOutcome, { status: 'failed' }>>;
}

export type NotificationChannels = Record<
    NotificationChannelId,
    NotificationChannel
>;
