import type {
    NotificationChannelId,
    NotificationSubject,
    SessionUser,
    SwitchableChannelId,
    UUID,
} from '@lightdash/common';
import type { NotificationMessageOutcome } from '../../../database/entities/notifications';
import type { InAppChannel } from './InAppChannel';

/** Written by the category. Plain text: each channel escapes it for its own format. */
export type NotificationWords = {
    /** Who did what, for channels that show the subject next to it. */
    action: string;
    /** The action and where it happened. */
    title: string;
    body: string;
    link: { label: string; path: string };
};

export type NotificationContent = NotificationWords & {
    subject: NotificationSubject;
};

/** In the order they happened. */
export type NotificationContents = [
    NotificationContent,
    ...NotificationContent[],
];

export interface SwitchableChannel {
    /** A recipient's messages wait this long after the first one, then go out together. */
    readonly digestWindowMinutes: number;
    isAvailable(organizationUuid: UUID): Promise<boolean>;
    /** Throwing means the messages failed. */
    send(
        recipient: SessionUser,
        contents: NotificationContents,
    ): Promise<Exclude<NotificationMessageOutcome, { status: 'failed' }>>;
}

export type NotificationChannels = Record<
    SwitchableChannelId,
    SwitchableChannel
> & { [NotificationChannelId.IN_APP]: InAppChannel };
