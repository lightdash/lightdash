import type {
    NotificationChannelId,
    SessionUser,
    UUID,
} from '@lightdash/common';

type NotificationSubject = {
    type: 'dashboardTile';
    dashboardName: string;
    tileName: string | null;
};

export type NotificationContent = {
    title: string;
    /** Plain text: each channel escapes it for its own format. */
    body: string;
    subject: NotificationSubject;
    link: { label: string; path: string };
};

export type SendOutcome =
    | { status: 'sent' }
    | { status: 'skipped'; reason: string };

export interface NotificationChannel {
    isAvailable(organizationUuid: UUID): Promise<boolean>;
    /** Throwing means the message failed. */
    send(
        recipient: SessionUser,
        items: NotificationContent[],
    ): Promise<SendOutcome>;
}

export type NotificationChannels = Record<
    NotificationChannelId,
    NotificationChannel
>;
